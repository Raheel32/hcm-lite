import { Icon } from "../components/ui.jsx";

export default function ComingSoonPage() {
  return (
    <div className="flex flex-col items-center rounded-xl bg-surface-container-lowest px-space-lg py-12 text-center shadow-card">
      <div className="mb-space-md flex h-16 w-16 items-center justify-center rounded-full bg-[#f4f6fa] text-outline">
        <Icon name="construction" className="text-[32px]" />
      </div>
      <p className="text-title-md text-on-surface">This screen is not built yet</p>
      <p className="mt-1 text-body-sm text-on-surface-variant">It is coming in a later step.</p>
    </div>
  );
}
