import { Box } from "@mui/material";

/** Decorative engraving for the pharmacy operations masthead; no domain state. */
export default function OwnerOverviewArt() {
  return (
    <Box
      component="svg"
      viewBox="0 0 300 150"
      fill="none"
      aria-hidden="true"
      focusable="false"
      sx={{
        position: "absolute",
        height: { xs: 88, sm: 118, md: 144 },
        width: { xs: 176, sm: 236, md: 288 },
        right: { xs: -14, sm: 112, md: 168 },
        bottom: { xs: -10, sm: -8, md: -13 },
        opacity: { xs: 0.46, sm: 0.75, md: 0.88 },
        pointerEvents: "none",
      }}
    >
      <g stroke="#e7ddff" strokeOpacity=".39" strokeWidth="1.1">
        <path d="M14 138H292M26 127H284M42 57V127M276 42V127M34 72H284M45 48H275" />
        <path d="M47 19V137M94 22V137M141 19V137M188 22V137M235 19V137M282 22V137" strokeOpacity=".19" strokeDasharray="1 6" />
        <rect x="63" y="89" width="31" height="36" rx="3" />
        <path d="M69 87v-8h19v8M62 105h32m-21 4h11" />
        <rect x="104" y="97" width="25" height="28" rx="3" />
        <path d="M108 95v-6h17v6m-18 15h19m-14 4h9" />
        <path d="M139 125v-22a4 4 0 0 1 4-4h35a4 4 0 0 1 4 4v22m-43-17h43m-36 6h15" />
        <rect x="68" y="52" width="23" height="19" rx="2" />
        <rect x="99" y="54" width="33" height="17" rx="2" />
        <path d="M74 59h10m-10 4h6m25-4h19m-19 4h13m22 10V56a2 2 0 0 1 2-2h32a2 2 0 0 1 2 2v17m-30-14h25" />
        <rect x="194" y="91" width="49" height="34" rx="3" />
        <path d="M201 102h32m-32 5h17m-17 5h10m35 13V99m5 26V99m5 26V99" />
      </g>
      <g stroke="#91ece4" strokeOpacity=".73" strokeWidth="1.2">
        <rect x="193" y="43" width="62" height="27" rx="4" fill="#67dacf" fillOpacity=".12" />
        <path d="M204 56.5h14m-7-7v14m14-10h21m-21 7h14M128 28.5h13m-6.5-6.5v13M267 93h12m-6-6v12" />
        <circle cx="135" cy="28.5" r="10.5" strokeOpacity=".19" />
      </g>
      <path d="M214 140h56" stroke="#a8eae5" strokeWidth="1.2" strokeOpacity=".53" strokeLinecap="round" />
    </Box>
  );
}
