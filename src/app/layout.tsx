import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Big Button — global click leaderboard",
  description:
    "Click one enormous button and battle for the top spot on a live global leaderboard.",
};

export const viewport: Viewport = {
  themeColor: "#05061a",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh text-slate-100 antialiased">
        {/* The hidden message below is a real HTML comment in the page source (React can't emit bare comments). */}
        <div hidden dangerouslySetInnerHTML={{ __html: "<!-- congratulations for finding this message! message an admin and include this keyword: clickerclicker -->" }} />
        {children}
      </body>
    </html>
  );
}
