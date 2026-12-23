import { PageHeader } from "../components/cards.jsx";
import Documents from "../components/Documents.jsx";

export default function MyDocumentsPage() {
  return (
    <div className="space-y-space-lg">
      <PageHeader title="My documents" subtitle="Files HR keeps about you. Only you, HR and the Admin can open them." />
      <Documents path="/documents/me" empty="Contracts and certificates that HR adds appear here." />
    </div>
  );
}
