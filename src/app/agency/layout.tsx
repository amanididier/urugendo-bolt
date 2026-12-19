import type { Metadata } from "next";

export const metadata: Metadata = {
  manifest: "/agency-manifest.json",
  icons: {
    icon: [{ url: "/urugendo-agency-app-icon.svg", type: "image/svg+xml", sizes: "any" }],
    shortcut: "/urugendo-agency-app-icon.svg",
  },
};

export default function AgencyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
