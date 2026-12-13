import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { getCurrentSession } from "@/lib/auth/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Movie Night — Community Suggestion Board & Polls",
  description:
    "Organize weekly Discord community movie nights with shared movie suggestions, upvotes, AI theme matching, and weighted polls.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { profile } = await getCurrentSession();

  return (
    <html lang="en" className="dark h-full antialiased">
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        <Navbar profile={profile} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>
      </body>
    </html>
  );
}
