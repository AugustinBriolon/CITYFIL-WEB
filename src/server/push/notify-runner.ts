import type { ApnsAlert, ApnsSender } from "@/server/push/apns";
import type { PushDeviceRepository } from "@/server/repositories/push-device-repository";

type Senders = { devices: Pick<PushDeviceRepository, "listForUser" | "forget">; apns: ApnsSender | null };

/**
 * Every device of one runner, each worded in its own language; a dead token is forgotten, any other failure only
 * logged. True when at least one device took it.
 */
export async function notifyRunner(
  { devices, apns }: Senders,
  userId: string,
  alertFor: (locale: string) => ApnsAlert,
): Promise<boolean> {
  if (!apns) return false;
  let sent = false;
  for (const device of await devices.listForUser(userId)) {
    const result = await apns.send(device, alertFor(device.locale)).catch((error: unknown) => {
      console.error("APNs push failed", error);
      return "failed" as const;
    });
    if (result === "gone") await devices.forget(device.token);
    sent ||= result === "sent";
  }
  return sent;
}
