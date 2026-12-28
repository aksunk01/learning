import { Geist, Geist_Mono } from "next/font/google";
import { DM_Sans } from 'next/font/google';
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { ColorIntensityProvider } from "@/components/providers/color-intensity-provider";
import { KanbanColumnsProvider } from "@/components/providers/kanban-columns-provider";
import { ActionWheelProvider } from "@/components/providers/action-wheel-provider";
import { ActionWheelPreferencesProvider } from "@/components/providers/action-wheel-preferences-provider";
import { FavoriteSemesterProvider } from "@/components/providers/favorite-semester-provider";
import { BreadcrumbProvider } from "@/components/providers/breadcrumb-provider";
import { GlobalWheelActions } from "@/components/action-wheel/global-wheel-actions";
import { AppDock } from "@/components/navigation/app-dock";
import { Topbar } from "@/components/navigation/topbar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

export const metadata = {
  title: "Dueboard",
  description: "By Abhiram Sunkara",
};


export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${dmSans.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col md:flex-row">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ColorIntensityProvider>
            <KanbanColumnsProvider>
              <ActionWheelPreferencesProvider>
                <FavoriteSemesterProvider>
                  <BreadcrumbProvider>
                    <ActionWheelProvider>
                      <GlobalWheelActions />
                      <AppDock />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <Topbar />
                        {children}
                      </div>
                    </ActionWheelProvider>
                  </BreadcrumbProvider>
                </FavoriteSemesterProvider>
              </ActionWheelPreferencesProvider>
            </KanbanColumnsProvider>
          </ColorIntensityProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
