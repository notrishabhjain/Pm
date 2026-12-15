import { supabase } from "./supabase";

/**
 * Web push (FR-NOT-2): this device registers its push endpoint. A device
 * registration, not an item, so it is written directly (RLS: own rows only).
 */
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function b64ToBytes(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function pushConfigured(): boolean {
  return !!VAPID;
}

export async function subscribePush(): Promise<string> {
  if (!pushSupported()) return "This browser cannot receive push notifications. On iPhone, add the app to the Home Screen first.";
  if (!VAPID) return "Push is not set up on this deployment (NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing).";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "Notifications are blocked for this site in the browser settings.";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) as BufferSource }));
  const j = sub.toJSON();
  const { error } = await supabase.from("pm_push_subscription").upsert(
    { endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "", user_agent: navigator.userAgent.slice(0, 200) },
    { onConflict: "endpoint" },
  );
  return error ? error.message : "This device will get notifications.";
}

export async function unsubscribePush(): Promise<string> {
  if (!pushSupported()) return "Nothing to do.";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from("pm_push_subscription").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
  return "This device will no longer get notifications.";
}
