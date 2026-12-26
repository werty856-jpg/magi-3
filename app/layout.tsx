import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MAGI-3 // NERV Decision System",
  description: "Three-agent collaborative decision engine",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body data-loading="true">{children}</body></html>;
}
