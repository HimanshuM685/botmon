import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Toaster } from "sonner";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "botmon: read the room", template: "%s · botmon" },
  description: "Upload your WhatsApp or Instagram chat and get an honest read on where things stand and what to do next.",
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#121212" }],
  interactiveWidget: "resizes-content", // Android: the page shrinks for the keyboard, so the coach's message box stays in view
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The script below may set data-theme before React starts.
    <html lang="en" className={`${geist.variable} antialiased`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="font-sans">
        {children}
        <Toaster position="bottom-center" toastOptions={{ style: { background: "var(--surface)", border: "1px solid var(--line)", color: "var(--fg)", borderRadius: 12 } }} />
      </body>
    </html>
  );
}
