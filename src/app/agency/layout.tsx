import type { Metadata } from "next";

export const metadata: Metadata = {
  manifest: "/agency-manifest.json",
};

export default function AgencyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
