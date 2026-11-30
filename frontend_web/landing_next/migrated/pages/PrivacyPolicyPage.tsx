import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { API_BASE_URL } from "../constants/api";
import LegalDocumentShell from "../components/LegalDocumentShell";
import LegalDocumentBody from "@chemisttasker/shared-ui/LegalDocumentBody";
import InformationVisibility from "@chemisttasker/shared-ui/InformationVisibility";

function VersionedDocument() {
  const params = useSearchParams();
  return <LegalDocumentShell title="Privacy Policy"><LegalDocumentBody requestedVersion={params.get("version")} baseUrl={API_BASE_URL} documentKey="privacy-policy" /><InformationVisibility /></LegalDocumentShell>;
}

export default function PrivacyPolicyPage() {
  return <Suspense fallback={<p role="status">Loading document…</p>}><VersionedDocument /></Suspense>;
}
