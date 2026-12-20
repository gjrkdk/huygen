import { PortalButton, type PortalTexts } from "./portal-button";

export function PaymentFailedNotice({ texts }: { texts: PortalTexts & { paymentFailed: string } }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-center gap-3 bg-red-50 px-6 py-2 text-sm text-red-900">
      <p>{texts.paymentFailed}</p>
      <PortalButton texts={{ openPortal: texts.openPortal, portalFailed: texts.portalFailed }} />
    </div>
  );
}
