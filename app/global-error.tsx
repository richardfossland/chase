"use client";

import { useReportBoundaryError } from "@/lib/client/ErrorReporter";

// Catches errors in the root layout itself. Must render its own <html>/<body>
// and cannot rely on the app stylesheet, so it is fully inline-styled.
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useReportBoundaryError(error);
  return (
    <html lang="no">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#ffffff",
          color: "#10251d",
          fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          textAlign: "center",
          padding: 24,
        }}
      >
        <div>
          <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden>
            <path d="M1 1h30v30H1z" fill="#fff" />
            <path d="M31 1v30H1z" fill="#ff7a1a" />
            <path d="M1 1h30v30H1z" fill="none" stroke="#10251d" strokeWidth="2" />
          </svg>
          <h2 style={{ fontWeight: 900, fontSize: 30, margin: "8px 0 0" }}>Noe gikk galt</h2>
          <p style={{ color: "#4a6056" }}>Last inn siden på nytt.</p>
          <button
            onClick={() => reset()}
            style={{
              marginTop: 20,
              minHeight: 48,
              padding: "0 24px",
              borderRadius: 12,
              border: "none",
              background: "#ff7a1a",
              color: "#10251d",
              fontWeight: 800,
              fontSize: 16,
              cursor: "pointer",
            }}
          >
            Prøv igjen
          </button>
        </div>
      </body>
    </html>
  );
}
