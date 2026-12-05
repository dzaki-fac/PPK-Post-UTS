import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { readLeaveAttachment, saveLeaveAttachment } from './attachments.js';
import { PORT, adminAuth, adminDb } from './config.js';
import {
  evaluateAttendanceLateness,
  startAttendanceWatcher,
} from './lateness.js';
import { PaymentNotificationEventType, sendToUser } from './notify.js';
import { openApiSpec, renderSwaggerHtml } from './openapi.js';
import {
  createPaymentForStudent,
  reconcileExpiredPendingPayments,
  reconcilePaymentStatusByOrderId,
} from './payments.js';
import { handleMidtransWebhook } from './webhook.js';

interface AuthenticatedRequest extends Request {
  uid?: string;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    res.status(401).json({ error: 'Autentikasi Firebase Bearer Token diperlukan.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(match[1]);
    req.uid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Token autentikasi tidak valid atau kedaluwarsa.' });
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.get('/', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'ppk-labportal-backend',
    mode: process.env.VERCEL ? 'vercel-serverless' : 'express-sandbox',
    endpoints: [
      'GET /docs',
      'GET /openapi.json',
      'GET /health',
      'POST /api/attendances/evaluate-lateness',
      'POST /api/attendances/evaluate-pending',
      'POST /api/notifications/dispatch',
      'POST /api/leaves/attachments',
      'GET /api/leaves/attachments/:attachmentId',
      'POST /api/payments/create',
      'POST /api/payments/reconcile',
      'POST /api/payments/webhook',
      'POST /api/admin/delete-user',
      'GET /api/cron/reconcile',
    ],
  });
});

app.get('/openapi.json', (_req, res) => {
  res.status(200).json(openApiSpec);
});

app.get('/docs', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(renderSwaggerHtml());
});

app.get('/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'ppk-labportal-backend',
    mode: process.env.VERCEL ? 'vercel-serverless' : 'express-sandbox',
    timestamp: new Date().toISOString(),
  });
});

app.post(
  '/api/attendances/evaluate-lateness',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const attendanceId = String(req.body?.attendanceId ?? '').trim();
    if (!attendanceId || !req.uid) {
      res.status(400).json({ error: 'attendanceId wajib diisi.' });
      return;
    }

    try {
      const attSnap = await adminDb.collection('attendances').doc(attendanceId).get();
      if (!attSnap.exists) {
        res.status(404).json({ error: 'Dokumen presensi tidak ditemukan.' });
        return;
      }

      const attStudentId = String(attSnap.data()?.studentId ?? '');
      if (attStudentId !== req.uid) {
        const callerSnap = await adminDb.collection('users').doc(req.uid).get();
        const callerRole = String(callerSnap.data()?.peran ?? '').toLowerCase();
        if (!['asprak', 'asisten', 'aslab'].includes(callerRole)) {
          res.status(403).json({ error: 'Anda tidak berwenang mengevaluasi dokumen presensi ini.' });
          return;
        }
      }

      const result = await evaluateAttendanceLateness(attendanceId);
      if (!result) {
        res.status(404).json({ error: 'Dokumen presensi tidak ditemukan.' });
        return;
      }
      res.status(200).json({ ok: true, result });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal mengevaluasi keterlambatan di server.',
      });
    }
  }
);

app.post(
  '/api/attendances/evaluate-pending',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }

    try {
      const pendingSnap = await adminDb
        .collection('attendances')
        .where('studentId', '==', req.uid)
        .where('lateness.evaluatedBy', '==', 'client')
        .limit(20)
        .get();

      const outcomes = await Promise.all(
        pendingSnap.docs.map((d) => evaluateAttendanceLateness(d.id))
      );
      res.status(200).json({
        ok: true,
        processed: pendingSnap.size,
        results: outcomes.filter(Boolean),
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal menyinkronkan evaluasi keterlambatan tertunda.',
      });
    }
  }
);

app.post(
  '/api/payments/create',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const fineId = String(req.body?.fineId ?? '').trim();
    const forceNew = Boolean(req.body?.forceNew);
    if (!fineId || !req.uid) {
      res.status(400).json({ error: 'fineId wajib diisi.' });
      return;
    }

    try {
      const result = await createPaymentForStudent({
        studentUid: req.uid,
        fineId,
        forceNew,
      });
      res.status(200).json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal membuat transaksi pembayaran.',
      });
    }
  }
);

app.post(
  '/api/payments/reconcile',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const paymentId = String(req.body?.paymentId ?? '').trim();
    if (!paymentId || !req.uid) {
      res.status(400).json({ error: 'paymentId wajib diisi.' });
      return;
    }

    try {
      const result = await reconcilePaymentStatusByOrderId(paymentId, req.uid);
      res.status(200).json({ ok: true, result });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal merekonsiliasi status transaksi.',
      });
    }
  }
);

const ALLOWED_DISPATCH_EVENTS = new Set<PaymentNotificationEventType>([
  'session_opened',
  'session_started',
  'schedule_updated',
  'leave_approved',
  'leave_rejected',
  'fine_created',
  'payment_success',
  'payment_failed',
  'payment_action_required',
]);

app.post(
  '/api/notifications/dispatch',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }

    try {
      const callerSnap = await adminDb.collection('users').doc(req.uid).get();
      const callerRole = String(callerSnap.data()?.peran ?? '').toLowerCase();
      if (!['asprak', 'asisten', 'aslab'].includes(callerRole)) {
        res.status(403).json({
          error: 'Hanya Asprak atau Aslab yang berwenang mengirim notifikasi praktikum.',
        });
        return;
      }

      const rawTargets = Array.isArray(req.body?.targetUserIds)
        ? (req.body.targetUserIds as unknown[])
        : [];
      const targetUserIds = Array.from(
        new Set(rawTargets.map((v) => String(v ?? '').trim()).filter(Boolean))
      ).slice(0, 200);

      const eventType = String(req.body?.eventType ?? '').trim() as PaymentNotificationEventType;
      const title = String(req.body?.title ?? '').trim();
      const body = String(req.body?.body ?? '').trim();
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : undefined;
      const relatedSessionId =
        typeof req.body?.relatedSessionId === 'string'
          ? req.body.relatedSessionId.trim()
          : undefined;
      const relatedLeaveId =
        typeof req.body?.relatedLeaveId === 'string'
          ? req.body.relatedLeaveId.trim()
          : undefined;

      if (
        targetUserIds.length === 0 ||
        !ALLOWED_DISPATCH_EVENTS.has(eventType) ||
        !title ||
        !body
      ) {
        res.status(400).json({ error: 'Payload notifikasi tidak lengkap atau tidak valid.' });
        return;
      }

      await Promise.all(
        targetUserIds.map((uid) =>
          sendToUser(uid, {
            eventType,
            title,
            body,
            ...(url ? { url } : {}),
            ...(relatedSessionId ? { relatedSessionId } : {}),
            ...(relatedLeaveId ? { relatedLeaveId } : {}),
          })
        )
      );

      res.status(200).json({ ok: true, count: targetUserIds.length });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal mengirim notifikasi praktikum dari server.',
      });
    }
  }
);

async function deleteDocsByQueries(
  refs: FirebaseFirestore.Query<FirebaseFirestore.DocumentData>[]
): Promise<void> {
  const seenPaths = new Set<string>();
  const allRefs: FirebaseFirestore.DocumentReference<FirebaseFirestore.DocumentData>[] = [];

  for (const q of refs) {
    const snap = await q.get();
    for (const d of snap.docs) {
      if (!seenPaths.has(d.ref.path)) {
        seenPaths.add(d.ref.path);
        allRefs.push(d.ref);
      }
    }
  }

  const CHUNK = 400;
  for (let i = 0; i < allRefs.length; i += CHUNK) {
    const batch = adminDb.batch();
    allRefs.slice(i, i + CHUNK).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

app.post(
  '/api/admin/delete-user',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const rawUid = String(req.body?.uid ?? '').trim();
    const rawEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const rawNim = String(req.body?.nim ?? '').replace(/\s+/g, '');

    if ((!rawUid && !rawEmail) || !req.uid) {
      res.status(400).json({ error: 'uid atau email target wajib diisi.' });
      return;
    }

    try {
      const callerSnap = await adminDb.collection('users').doc(req.uid).get();
      const callerRole = String(callerSnap.data()?.peran ?? '').toLowerCase();
      if (callerRole !== 'aslab') {
        res.status(403).json({ error: 'Hanya Aslab yang berwenang menghapus akun pengguna.' });
        return;
      }

      const uidSet = new Set<string>();
      const nimSet = new Set<string>();
      const emailSet = new Set<string>();
      if (rawUid) uidSet.add(rawUid);
      if (rawNim) nimSet.add(rawNim);
      if (rawEmail) emailSet.add(rawEmail);

      if (rawEmail) {
        const authUser = await adminAuth.getUserByEmail(rawEmail).catch(() => null);
        if (authUser?.uid) uidSet.add(authUser.uid);

        const [byEmail, byEmailLower, byMemberEmail] = await Promise.all([
          adminDb.collection('users').where('email', '==', rawEmail).get(),
          adminDb.collection('users').where('emailLower', '==', rawEmail).get(),
          adminDb.collection('lab_members').where('emailLower', '==', rawEmail).get(),
        ]);
        [...byEmail.docs, ...byEmailLower.docs].forEach((d) => {
          uidSet.add(d.id);
          const nimVal = String(d.data()?.nim ?? '').replace(/\s+/g, '');
          if (nimVal) nimSet.add(nimVal);
        });
        byMemberEmail.docs.forEach((d) => {
          const u = String(d.data()?.uid ?? '').trim();
          const n = String(d.data()?.nim ?? '').replace(/\s+/g, '');
          if (u) uidSet.add(u);
          if (n) nimSet.add(n);
        });
      }

      for (const targetUid of Array.from(uidSet)) {
        const targetSnap = await adminDb.collection('users').doc(targetUid).get();
        if (targetSnap.exists) {
          const data = targetSnap.data() || {};
          const targetRole = String(data.peran ?? '').toLowerCase();
          if (targetRole === 'aslab') {
            res.status(403).json({ error: 'Akun Aslab tidak dapat dihapus melalui endpoint ini.' });
            return;
          }
          const e = String(data.emailLower ?? data.email ?? '').trim().toLowerCase();
          const n = String(data.nim ?? '').replace(/\s+/g, '');
          if (e) emailSet.add(e);
          if (n) nimSet.add(n);
        }
      }

      // Hapus seluruh data terkait user: lab_members, attendances, leave_requests, fines, payments, notifications, users
      const deleteQueries: FirebaseFirestore.Query<FirebaseFirestore.DocumentData>[] = [];
      for (const e of emailSet) {
        deleteQueries.push(adminDb.collection('lab_members').where('emailLower', '==', e));
        deleteQueries.push(adminDb.collection('users').where('email', '==', e));
        deleteQueries.push(adminDb.collection('users').where('emailLower', '==', e));
      }
      for (const u of uidSet) {
        deleteQueries.push(adminDb.collection('lab_members').where('uid', '==', u));
        deleteQueries.push(adminDb.collection('attendances').where('studentId', '==', u));
        deleteQueries.push(adminDb.collection('leave_requests').where('studentId', '==', u));
        deleteQueries.push(adminDb.collection('fines').where('studentId', '==', u));
        deleteQueries.push(adminDb.collection('payments').where('studentId', '==', u));
        deleteQueries.push(adminDb.collection('notifications').where('targetUserId', '==', u));
      }
      for (const n of nimSet) {
        deleteQueries.push(adminDb.collection('attendances').where('studentNim', '==', n));
        deleteQueries.push(adminDb.collection('attendances').where('studentId', '==', n));
        deleteQueries.push(adminDb.collection('leave_requests').where('studentNim', '==', n));
        deleteQueries.push(adminDb.collection('leave_requests').where('studentId', '==', n));
        deleteQueries.push(adminDb.collection('fines').where('studentNim', '==', n));
        deleteQueries.push(adminDb.collection('fines').where('studentId', '==', n));
        deleteQueries.push(adminDb.collection('payments').where('studentNim', '==', n));
      }

      await deleteDocsByQueries(deleteQueries);

      for (const targetUid of uidSet) {
        await adminDb.collection('users').doc(targetUid).delete().catch(() => {});
        await adminAuth.deleteUser(targetUid).catch((err: any) => {
          if (err?.code !== 'auth/user-not-found') throw err;
        });
      }

      res.status(200).json({ ok: true, deletedUids: Array.from(uidSet) });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal menghapus akun dan seluruh data pengguna.',
      });
    }
  }
);

app.post(
  '/api/leaves/attachments',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }

    const fileName = String(req.body?.fileName ?? '').trim();
    const mimeType =
      typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : undefined;
    const base64Data = String(req.body?.base64Data ?? '');

    if (!fileName || !base64Data) {
      res.status(400).json({ error: 'Nama file dan isi berkas wajib diisi.' });
      return;
    }

    try {
      const host = req.get('host');
      const publicBaseUrl =
        process.env.PUBLIC_BACKEND_URL?.trim() ||
        (process.env.VERCEL
          ? 'https://ppk-labportal-backend.vercel.app'
          : host
          ? `${req.protocol}://${host}`
          : 'https://ppk-labportal-backend.vercel.app');

      const result = await saveLeaveAttachment({
        ownerUid: req.uid,
        fileName,
        mimeType,
        base64Data,
        publicBaseUrl,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah berkas lampiran izin.',
      });
    }
  }
);

app.get('/api/leaves/attachments/:attachmentId', async (req: Request, res: Response) => {
  const rawId = req.params.attachmentId;
  const attachmentId = Array.isArray(rawId) ? String(rawId[0] ?? '') : String(rawId ?? '');
  const queryToken = typeof req.query?.token === 'string' ? req.query.token : undefined;
  const authHeader = req.headers.authorization || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);

  try {
    const file = await readLeaveAttachment({
      attachmentId,
      queryToken,
      bearerToken: bearerMatch?.[1],
    });

    const encodedName = encodeURIComponent(file.fileName);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${file.disposition}; filename="${file.fileName}"; filename*=UTF-8''${encodedName}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.status(200).send(file.buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal membuka berkas lampiran.';
    if (message.startsWith('NOT_FOUND:')) {
      res.status(404).json({ error: message.replace(/^NOT_FOUND:/, '') });
      return;
    }
    if (message.startsWith('UNAUTHORIZED:')) {
      res.status(401).json({ error: message.replace(/^UNAUTHORIZED:/, '') });
      return;
    }
    res.status(500).json({ error: message });
  }
});

app.all('/api/payments/webhook', handleMidtransWebhook);

app.get('/api/cron/reconcile', async (req: Request, res: Response) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret && req.headers.authorization !== `Bearer ${cronSecret}`) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    await reconcileExpiredPendingPayments();
    const pendingSnap = await adminDb
      .collection('attendances')
      .where('lateness.evaluatedBy', '==', 'client')
      .limit(50)
      .get();
    await Promise.all(pendingSnap.docs.map((d) => evaluateAttendanceLateness(d.id)));
    res.status(200).json({ ok: true, evaluatedAttendances: pendingSnap.size });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Cron reconcile failed.',
    });
  }
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`[ppk-labportal-backend] Listening on port ${PORT}`);
    try {
      startAttendanceWatcher();
    } catch (err) {
      console.warn(
        '[ppk-labportal-backend] Watcher tidak aktif (periksa kredensial Firebase Admin):',
        err instanceof Error ? err.message : err
      );
    }
    setInterval(() => {
      void reconcileExpiredPendingPayments().catch(() => {});
    }, 15 * 60 * 1000);
  });
}

export { app };
export default app;
