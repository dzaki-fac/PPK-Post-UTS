/**
 * Spesifikasi OpenAPI 3.0.3 & renderer Swagger UI untuk backend PPK LabPortal.
 */

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'PPK LabPortal Backend API',
    version: '1.0.0',
    description:
      'Dokumentasi REST API resmi PPK LabPortal untuk evaluasi keterlambatan presensi, pembayaran denda Midtrans Snap Sandbox, rekonsiliasi webhook SHA-512, penyimpanan lampiran izin, pengiriman push notification (FCM/Expo Push), dan manajemen pengguna.',
  },
  servers: [
    {
      url: 'https://ppk-labportal-backend.vercel.app',
      description: 'Vercel Production Server',
    },
    {
      url: 'http://localhost:8080',
      description: 'Local Development Server',
    },
  ],
  tags: [
    { name: 'System', description: 'Informasi layanan & health check backend' },
    { name: 'Attendances', description: 'Evaluasi keterlambatan presensi otoritatif & denda' },
    { name: 'Payments', description: 'Transaksi denda Midtrans Snap, rekonsiliasi, dan webhook' },
    { name: 'Leaves', description: 'Unggah dan unduh lampiran bukti permohonan izin' },
    { name: 'Notifications', description: 'Pengiriman push notification melalui FCM & Expo Push' },
    { name: 'Admin', description: 'Operasi administratif khusus Aslab' },
    { name: 'Cron', description: 'Penjadwalan rekonsiliasi otomatis harian' },
  ],
  components: {
    securitySchemes: {
      FirebaseBearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase ID Token',
        description: 'Token autentikasi Firebase Auth dari client (`await user.getIdToken()`).',
      },
      CronSecretAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'CRON_SECRET',
        description: 'Bearer token opsional dari `CRON_SECRET` untuk Vercel Cron.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'string',
            example: 'Autentikasi Firebase Bearer Token diperlukan.',
          },
        },
      },
      LatenessResult: {
        type: 'object',
        properties: {
          attendanceId: { type: 'string', example: 'sesi-1_uidPraktikan01' },
          attendanceStatus: { type: 'string', enum: ['hadir', 'terlambat'], example: 'terlambat' },
          lateMinutes: { type: 'integer', example: 18 },
          fineCreated: { type: 'boolean', example: true },
          fineId: { type: 'string', example: 'sesi-1_uidPraktikan01' },
        },
      },
      ReconcileApplyResult: {
        type: 'object',
        properties: {
          paymentId: { type: 'string', example: 'INV-20261204-A1B2C3D4-1' },
          fineId: { type: 'string', example: 'sesi-1_uidPraktikan01' },
          previousStatus: { type: 'string', enum: ['pending', 'success', 'failed'], example: 'pending' },
          nextStatus: { type: 'string', enum: ['pending', 'success', 'failed'], example: 'success' },
          transitioned: { type: 'boolean', example: true },
        },
      },
    },
  },
  paths: {
    '/': {
      get: {
        tags: ['System'],
        summary: 'Informasi layanan & daftar endpoint backend',
        responses: {
          '200': {
            description: 'Metadata layanan dan daftar endpoint yang tersedia.',
            content: {
              'application/json': {
                example: {
                  ok: true,
                  service: 'ppk-labportal-backend',
                  mode: 'vercel-serverless',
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
                },
              },
            },
          },
        },
      },
    },
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check ketersediaan backend',
        responses: {
          '200': {
            description: 'Backend aktif dan siap melayani request.',
            content: {
              'application/json': {
                example: {
                  ok: true,
                  service: 'ppk-labportal-backend',
                  mode: 'vercel-serverless',
                  timestamp: '2026-12-05T07:38:00.215Z',
                },
              },
            },
          },
        },
      },
    },
    '/api/attendances/evaluate-lateness': {
      post: {
        tags: ['Attendances'],
        summary: 'Evaluasi keterlambatan presensi & penerbitan denda',
        description:
          'Memverifikasi dokumen presensi terhadap waktu mulai/dibuka sesi dan toleransi lab (`graceMinutes`), menentukan status `hadir` atau `terlambat`, serta menerbitkan tagihan denda deterministik ke `/fines/{attendanceId}` jika terlambat.',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['attendanceId'],
                properties: {
                  attendanceId: { type: 'string', example: 'sesi-1_uidPraktikan01' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Evaluasi keterlambatan berhasil.',
            content: {
              'application/json': {
                example: {
                  ok: true,
                  result: {
                    attendanceId: 'sesi-1_uidPraktikan01',
                    attendanceStatus: 'terlambat',
                    lateMinutes: 18,
                    fineCreated: true,
                    fineId: 'sesi-1_uidPraktikan01',
                  },
                },
              },
            },
          },
          '400': {
            description: 'Parameter attendanceId kosong.',
            content: {
              'application/json': { example: { error: 'attendanceId wajib diisi.' } },
            },
          },
          '401': {
            description: 'Firebase Bearer token tidak ada atau tidak valid.',
            content: {
              'application/json': { example: { error: 'Autentikasi Firebase Bearer Token diperlukan.' } },
            },
          },
          '403': {
            description: 'Pemanggil bukan pemilik presensi dan bukan Asprak/Aslab.',
            content: {
              'application/json': {
                example: { error: 'Anda tidak berwenang mengevaluasi dokumen presensi ini.' },
              },
            },
          },
          '404': {
            description: 'Dokumen presensi tidak ditemukan.',
            content: {
              'application/json': { example: { error: 'Dokumen presensi tidak ditemukan.' } },
            },
          },
        },
      },
    },
    '/api/attendances/evaluate-pending': {
      post: {
        tags: ['Attendances'],
        summary: 'Sinkronisasi seluruh presensi yang masih dievaluasi client',
        security: [{ FirebaseBearerAuth: [] }],
        responses: {
          '200': {
            description: 'Sinkronisasi presensi tertunda selesai.',
            content: {
              'application/json': {
                example: {
                  ok: true,
                  processed: 1,
                  results: [
                    {
                      attendanceId: 'sesi-1_uidPraktikan01',
                      attendanceStatus: 'hadir',
                      lateMinutes: 4,
                      fineCreated: false,
                    },
                  ],
                },
              },
            },
          },
          '401': {
            description: 'Token autentikasi hilang atau tidak valid.',
            content: {
              'application/json': { example: { error: 'Autentikasi Firebase Bearer Token diperlukan.' } },
            },
          },
        },
      },
    },
    '/api/payments/create': {
      post: {
        tags: ['Payments'],
        summary: 'Buat atau gunakan ulang transaksi Midtrans Snap Sandbox',
        description:
          'Membuat transaksi Midtrans Snap untuk tagihan `fineId` milik pengguna terautentikasi. Nominal selalu dibaca dari Firestore `/fines/{fineId}`, dan transaksi `pending` yang masih aktif akan di-reuse kecuali `forceNew: true`.',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['fineId'],
                properties: {
                  fineId: { type: 'string', example: 'sesi-1_uidPraktikan01' },
                  forceNew: { type: 'boolean', default: false, example: false },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Link pembayaran Snap Sandbox berhasil dibuat atau di-reuse.',
            content: {
              'application/json': {
                example: {
                  paymentId: 'INV-20261204-A1B2C3D4-1',
                  redirectUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/9f7c1b22-0000-4444-8888-123456abcdef',
                  reused: false,
                },
              },
            },
          },
          '400': {
            description: 'fineId tidak valid, tagihan sudah lunas, atau milik pengguna lain.',
            content: {
              'application/json': {
                example: { error: 'Tagihan denda ini sudah berstatus lunas.' },
              },
            },
          },
          '401': {
            description: 'Token autentikasi tidak valid.',
            content: {
              'application/json': { example: { error: 'Autentikasi Firebase Bearer Token diperlukan.' } },
            },
          },
        },
      },
    },
    '/api/payments/reconcile': {
      post: {
        tags: ['Payments'],
        summary: 'Rekonsiliasi status transaksi ke Midtrans Status API',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['paymentId'],
                properties: {
                  paymentId: { type: 'string', example: 'INV-20261204-A1B2C3D4-1' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Status transaksi berhasil direkonsiliasi.',
            content: {
              'application/json': {
                example: {
                  ok: true,
                  result: {
                    paymentId: 'INV-20261204-A1B2C3D4-1',
                    fineId: 'sesi-1_uidPraktikan01',
                    previousStatus: 'pending',
                    nextStatus: 'success',
                    transitioned: true,
                  },
                },
              },
            },
          },
          '400': {
            description: 'paymentId kosong, transaksi tidak ditemukan, atau bukan milik pengguna.',
            content: {
              'application/json': { example: { error: 'Transaksi pembayaran tidak ditemukan.' } },
            },
          },
          '401': {
            description: 'Token autentikasi tidak valid.',
            content: {
              'application/json': { example: { error: 'Autentikasi Firebase Bearer Token diperlukan.' } },
            },
          },
        },
      },
    },
    '/api/payments/webhook': {
      post: {
        tags: ['Payments'],
        summary: 'Webhook HTTP Notification dari Midtrans Sandbox',
        description:
          'Memverifikasi signature SHA-512 (`order_id + status_code + gross_amount + serverKey`) secara timing-safe, menjaga idempotensi via `/payment_events/{eventId}`, lalu merekonsiliasi status ke Midtrans Status API.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['order_id', 'status_code', 'gross_amount', 'signature_key'],
                properties: {
                  order_id: { type: 'string', example: 'INV-20261204-A1B2C3D4-1' },
                  status_code: { type: 'string', example: '200' },
                  gross_amount: { type: 'string', example: '10000.00' },
                  transaction_status: { type: 'string', example: 'settlement' },
                  transaction_time: { type: 'string', example: '2026-12-04 19:35:00' },
                  signature_key: { type: 'string', example: '9f8e7d6c5b4a...sha512hex' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Webhook diproses atau terdeteksi sebagai duplikat idempoten.',
            content: {
              'application/json': { example: { ok: true } },
            },
          },
          '400': {
            description: 'Payload tidak lengkap atau gross_amount tidak sesuai tagihan.',
            content: {
              'application/json': {
                example: { error: 'Nominal gross_amount tidak sesuai dengan tagihan.' },
              },
            },
          },
          '403': {
            description: 'Signature SHA-512 tidak valid.',
            content: {
              'application/json': { example: { error: 'Signature webhook tidak valid.' } },
            },
          },
          '404': {
            description: 'Dokumen transaksi pembayaran tidak ditemukan.',
            content: {
              'application/json': { example: { error: 'Transaksi pembayaran tidak ditemukan.' } },
            },
          },
          '405': {
            description: 'Method HTTP selain POST ditolak.',
            content: {
              'application/json': { example: { error: 'Method Not Allowed' } },
            },
          },
        },
      },
    },
    '/api/leaves/attachments': {
      post: {
        tags: ['Leaves'],
        summary: 'Unggah lampiran bukti pengajuan izin (maks. 2,5 MB)',
        description:
          'Menyimpan berkas gambar, PDF, atau dokumen (base64) ke Firestore `/leave_attachments` dalam potongan 500 KB dan mengembalikan URL pratinjau/unduh bertoken.',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['fileName', 'base64Data'],
                properties: {
                  fileName: { type: 'string', example: 'surat-dokter.pdf' },
                  mimeType: { type: 'string', example: 'application/pdf' },
                  base64Data: { type: 'string', example: 'JVBERi0xLjQK...' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Lampiran berhasil disimpan.',
            content: {
              'application/json': {
                example: {
                  attachmentId: 'att-7c8f12e0-5c11-4890-8111-f0f0a1b2c3d4',
                  fileName: 'surat-dokter.pdf',
                  mimeType: 'application/pdf',
                  sizeBytes: 184320,
                  url: 'https://ppk-labportal-backend.vercel.app/api/leaves/attachments/att-7c8f12e0-5c11-4890-8111-f0f0a1b2c3d4?token=ab12cd34...',
                },
              },
            },
          },
          '400': {
            description: 'Payload tidak lengkap atau ukuran berkas melebihi 2,5 MB.',
            content: {
              'application/json': { example: { error: 'Ukuran berkas maksimal 2,5 MB.' } },
            },
          },
          '401': {
            description: 'Autentikasi diperlukan.',
            content: {
              'application/json': { example: { error: 'Autentikasi Firebase Bearer Token diperlukan.' } },
            },
          },
        },
      },
    },
    '/api/leaves/attachments/{attachmentId}': {
      get: {
        tags: ['Leaves'],
        summary: 'Ambil/pratinjau file lampiran bukti izin',
        parameters: [
          {
            name: 'attachmentId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
            example: 'att-7c8f12e0-5c11-4890-8111-f0f0a1b2c3d4',
          },
          {
            name: 'token',
            in: 'query',
            required: false,
            schema: { type: 'string' },
            description: 'Access token acak 48-hex dari URL lampiran; opsional jika mengirim header Authorization Bearer.',
          },
        ],
        responses: {
          '200': {
            description: 'Binary file dengan header Content-Type & Content-Disposition.',
            content: {
              'application/pdf': {},
              'image/jpeg': {},
              'image/png': {},
            },
          },
          '401': {
            description: 'Token URL maupun Firebase Bearer token tidak valid.',
            content: {
              'application/json': { example: { error: 'Akses berkas memerlukan token autentikasi.' } },
            },
          },
          '404': {
            description: 'Berkas lampiran tidak ditemukan.',
            content: {
              'application/json': { example: { error: 'Berkas lampiran tidak ditemukan.' } },
            },
          },
        },
      },
    },
    '/api/notifications/dispatch': {
      post: {
        tags: ['Notifications'],
        summary: 'Kirim push notification & log notifikasi praktikum (Asprak/Aslab)',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['targetUserIds', 'eventType', 'title', 'body'],
                properties: {
                  targetUserIds: {
                    type: 'array',
                    items: { type: 'string' },
                    example: ['uidPraktikan01', 'uidPraktikan02'],
                  },
                  eventType: {
                    type: 'string',
                    enum: [
                      'session_opened',
                      'session_started',
                      'schedule_updated',
                      'leave_approved',
                      'leave_rejected',
                      'fine_created',
                      'payment_success',
                      'payment_failed',
                      'payment_action_required',
                    ],
                    example: 'session_opened',
                  },
                  title: { type: 'string', example: 'Sesi Praktikum Dibuka' },
                  body: { type: 'string', example: 'Praktikum PPK Kelas A telah dibuka oleh Asprak.' },
                  url: { type: 'string', example: '/praktikan/detail-sesi/sesi-1' },
                  relatedSessionId: { type: 'string', example: 'sesi-1' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Notifikasi diproses untuk seluruh target.',
            content: {
              'application/json': { example: { ok: true, count: 2 } },
            },
          },
          '400': {
            description: 'Payload notifikasi tidak lengkap atau eventType tidak valid.',
            content: {
              'application/json': {
                example: { error: 'Payload notifikasi tidak lengkap atau tidak valid.' },
              },
            },
          },
          '403': {
            description: 'Pemanggil bukan Asprak/Aslab.',
            content: {
              'application/json': {
                example: { error: 'Hanya Asprak atau Aslab yang berwenang mengirim notifikasi praktikum.' },
              },
            },
          },
        },
      },
    },
    '/api/admin/delete-user': {
      post: {
        tags: ['Admin'],
        summary: 'Hapus akun pengguna beserta seluruh jejak data Firestore & Firebase Auth (khusus Aslab)',
        security: [{ FirebaseBearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  uid: { type: 'string', example: 'uidTarget01' },
                  email: { type: 'string', example: 'praktikan@students.undip.ac.id' },
                  nim: { type: 'string', example: '24060124120026' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Akun dan data terkait berhasil dihapus.',
            content: {
              'application/json': { example: { ok: true, deletedUids: ['uidTarget01'] } },
            },
          },
          '400': {
            description: 'uid dan email sama-sama kosong.',
            content: {
              'application/json': { example: { error: 'uid atau email target wajib diisi.' } },
            },
          },
          '403': {
            description: 'Pemanggil bukan Aslab atau target adalah akun Aslab.',
            content: {
              'application/json': {
                example: { error: 'Hanya Aslab yang berwenang menghapus akun pengguna.' },
              },
            },
          },
        },
      },
    },
    '/api/cron/reconcile': {
      get: {
        tags: ['Cron'],
        summary: 'Cron harian rekonsiliasi transaksi kedaluwarsa & evaluasi keterlambatan tertunda',
        security: [{ CronSecretAuth: [] }],
        responses: {
          '200': {
            description: 'Cron berhasil dijalankan.',
            content: {
              'application/json': { example: { ok: true, evaluatedAttendances: 0 } },
            },
          },
          '401': {
            description: 'Bearer CRON_SECRET tidak cocok.',
            content: {
              'application/json': { example: { error: 'Unauthorized' } },
            },
          },
        },
      },
    },
  },
} as const;

export function renderSwaggerHtml(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PPK LabPortal — Swagger API Documentation</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #f8fafc; }
    .swagger-ui .topbar { background-color: #1b365d; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: '/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        persistAuthorization: true,
        tryItOutEnabled: true,
      });
    };
  </script>
</body>
</html>`;
}
