import React from "react";

interface FooterBarProps {
  extraText?: string;
}

export function FooterBar({ extraText }: FooterBarProps) {
  return (
    <footer className="mt-auto border-t border-[#E2E8F0] bg-white py-3.5 px-4 sm:px-6">
      <div className="max-w-[1440px] mx-auto text-center text-[11px] text-slate-500">
        SAMADHAAN OS • National TB Elimination Programme (NTEP) &amp; India HIV/AIDS Alliance
        Partner Initiative • Supported by MoHFW &amp; State Prison Authorities • 100% Google
        Sheets-Native with Two-Way Write-Back
        {extraText ? ` • ${extraText}` : ""}
      </div>
    </footer>
  );
}
