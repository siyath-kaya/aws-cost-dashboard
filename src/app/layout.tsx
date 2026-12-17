import type { Metadata } from "next";
import { Noto_Sans, Ubuntu_Mono } from "next/font/google";
import Script from "next/script";
import { DashboardProvider } from "@/components/DashboardProvider";
import { Sidebar } from "@/components/Sidebar";
import { ThemeSync } from "@/components/ThemeSync";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// Same families as the Google Fonts import, self-hosted by Next: Noto Sans (variable weight 100-900, normal + italic)
// for text, Ubuntu Mono (400/700, normal + italic) for monospaced text.
const notoSans = Noto_Sans({
  variable: "--font-noto-sans",
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
});

const ubuntuMono = Ubuntu_Mono({
  variable: "--font-ubuntu-mono",
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Cloud Billing Dashboard",
  description: "Cost monitoring for AWS",
};

// Runs before first paint: saved choice wins, otherwise follow the OS setting.
const themeScript = `try{var t=localStorage.getItem("theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${notoSans.variable} ${ubuntuMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        {/* A plain <script> in a component triggers a React 19 warning; next/script's beforeInteractive
            puts this in the server HTML so the theme is set before first paint. */}
        <Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: themeScript }} />
        <ThemeSync />
        <TooltipProvider>
          <div className="flex min-h-screen flex-col md:flex-row">
            <Sidebar />
            <main className="min-w-0 flex-1">
              <DashboardProvider>{children}</DashboardProvider>
            </main>
          </div>
        </TooltipProvider>
      </body>
    </html>
  );
}