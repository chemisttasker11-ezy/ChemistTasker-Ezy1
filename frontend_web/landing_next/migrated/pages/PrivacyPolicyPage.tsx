import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { API_BASE_URL } from "../constants/api";
import LegalDocumentShell from "../components/LegalDocumentShell";
import LegalDocumentBody from "@chemisttasker/shared-ui/LegalDocumentBody";

function VersionedDocument() {
  const params = useSearchParams();
  return <LegalDocumentShell title="Privacy Policy"><LegalDocumentBody requestedVersion={params.get("version")} baseUrl={API_BASE_URL} documentKey="privacy-policy" /></LegalDocumentShell>;
}

export default function PrivacyPolicyPage() {
  return <Suspense fallback={<p role="status">Loading document…</p>}><VersionedDocument /></Suspense>;
}
