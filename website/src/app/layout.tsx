import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Data Problem Threatening Human Survival in Deep Space",
  description:
    "An independent analysis of NASA's BPS benchmark dataset for space biology.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
