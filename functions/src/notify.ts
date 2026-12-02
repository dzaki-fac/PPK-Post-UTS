import { EXPO_PUSH_ENDPOINT, adminDb, adminMessaging } from './config.js';

export type PaymentNotificationEventType =
  | 'fine_created'
  | 'payment_success'
  | 'payment_failed'
  | 'payment_action_required'
  | 'session_opened'
  | 'session_started'
  | 'schedule_updated'
  | 'leave_approved'
  | 'leave_rejected';

export interface UserNotificationPayload {
  eventType: PaymentNotificationEventType;
  title: string;
  body: string;
  url?: string;
  targetRole?: 'praktikan' | 'asprak' | 'aslab';
  relatedSessionId?: string;
  relatedLeaveId?: string;
  relatedFineId?: string;
  relatedPaymentId?: string;
}

/**
 * Mengirim push notification melalui FCM (fcmToken) atau fallback ke Expo Push API
 * (expoPushToken), lalu mencatat log notifikasi ke Firestore /notifications. Non-blocking.
 */
export async function sendToUser(
  uid: string,
  payload: UserNotificationPayload
): Promise<void> {
  if (!uid) return;

  let deliveryStatus: 'sent' | 'failed' | 'in_app_only' = 'in_app_only';

  try {
    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.data() as Record<string, unknown> | undefined;
    const expoPushToken =
      typeof userData?.expoPushToken === 'string' ? userData.expoPushToken.trim() : '';
    const fcmToken =
      typeof userData?.fcmToken === 'string' ? userData.fcmToken.trim() : '';

    const defaultUrl = payload.relatedFineId
      ? `/praktikan/tagihan/${payload.relatedFineId}`
      : payload.relatedSessionId
        ? `/praktikan/detail-sesi/${payload.relatedSessionId}`
        : payload.relatedLeaveId
          ? '/praktikan/riwayat'
          : '/praktikan/tagihan';

    const pushData: Record<string, string> = {
      eventType: payload.eventType,
      url: payload.url || defaultUrl,
      ...(payload.relatedSessionId
        ? { relatedSessionId: payload.relatedSessionId }
        : {}),
      ...(payload.relatedLeaveId
        ? { relatedLeaveId: payload.relatedLeaveId }
        : {}),
      ...(payload.relatedFineId ? { relatedFineId: payload.relatedFineId } : {}),
      ...(payload.relatedPaymentId
        ? { relatedPaymentId: payload.relatedPaymentId }
        : {}),
    };

    if (userData?.notificationsEnabled !== false && (fcmToken || expoPushToken)) {
      let sentViaFcm = false;

      if (fcmToken) {
        try {
          await adminMessaging.send({
            token: fcmToken,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            android: {
              priority: 'high',
              notification: {
                channelId: 'praktikum-updates',
                sound: 'default',
              },
            },
            apns: {
              payload: {
                aps: {
                  sound: 'default',
                },
              },
            },
            data: pushData,
          });
          deliveryStatus = 'sent';
          sentViaFcm = true;
        } catch (fcmErr) {
          console.warn(
            '[notify] FCM send failed, checking Expo Push fallback:',
            fcmErr instanceof Error ? fcmErr.message : fcmErr
          );
          deliveryStatus = 'failed';
        }
      }

      if (!sentViaFcm && expoPushToken) {
        try {
          const res = await fetch(EXPO_PUSH_ENDPOINT, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              to: expoPushToken,
              sound: 'default',
              title: payload.title,
              body: payload.body,
              channelId: 'praktikum-updates',
              data: pushData,
            }),
          });

          if (!res.ok) {
            deliveryStatus = 'failed';
          } else {
            const ticketPayload = (await res.json()) as {
              data?: { status?: string } | { status?: string }[];
            };
            const ticket = Array.isArray(ticketPayload.data)
              ? ticketPayload.data[0]
              : ticketPayload.data;
            deliveryStatus = ticket?.status === 'ok' ? 'sent' : 'failed';
          }
        } catch {
          deliveryStatus = 'failed';
        }
      }
    }

    await adminDb.collection('notifications').add({
      targetUserId: uid,
      targetRole: payload.targetRole || 'praktikan',
      eventType: payload.eventType,
      title: payload.title,
      body: payload.body,
      ...(payload.relatedSessionId ? { relatedSessionId: payload.relatedSessionId } : {}),
      ...(payload.relatedLeaveId ? { relatedLeaveId: payload.relatedLeaveId } : {}),
      ...(payload.relatedFineId ? { relatedFineId: payload.relatedFineId } : {}),
      ...(payload.relatedPaymentId ? { relatedPaymentId: payload.relatedPaymentId } : {}),
      isRead: false,
      deliveryStatus,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[notify] Gagal menulis log notifikasi:', err instanceof Error ? err.message : err);
  }
}

export function formatRupiahId(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${new Intl.NumberFormat('id-ID').format(safe)}`;
}
