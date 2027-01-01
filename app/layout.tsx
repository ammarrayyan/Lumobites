import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./lumo-premium.css";
import Script from "next/script";
import Link from "next/link";
import { cookies } from "next/headers";
import { verifyAccountSessionToken } from "@/lib/accountAuth";
import Navbar from "@/components/Navbar";
import PwaRegister from "@/components/PwaRegister";
import NativeLayoutRefresh from "@/components/NativeLayoutRefresh";
import PwaInstallBanner from "@/components/PwaInstallBanner";
import PwaSplashScreen from "@/components/PwaSplashScreen";
import ScrollLockWhenModalOpen from "@/components/ScrollLockWhenModalOpen";
import FloatingQRCode from "@/components/FloatingQRCode";
import PushManager from "@/components/PushManager";
import MobileBottomNav from "@/components/MobileBottomNav";
import FeatureTour from "@/components/FeatureTour";
import TermsModal from "@/components/TermsModal";
import MobileLongPressProtection from "@/components/MobileLongPressProtection";

const inter = Inter({ subsets: ["latin"], display: "swap" });
const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plus-jakarta",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  metadataBase: new URL("https://lumobites.net"),
  alternates: { canonical: "/" },
  title: "Lumo Bites - Lost Pets, Pet Adoption & Pet Sitters in Louisville, KY",
  description: "Post or search lost pets, meet adoptable pets from Partner Shelters, and find local ID-checked pet sitters. Free to join. Based in Louisville, Kentucky.",
  manifest: "/manifest.json",
  icons: {
    icon: "/Logo.png",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Lumo Bites - Lost Pets, Pet Adoption & Pet Sitters in Louisville, KY",
    description: "Post or search lost pets, meet adoptable pets from Partner Shelters, and find local ID-checked pet sitters. Free to join. Based in Louisville, Kentucky.",
    url: "https://lumobites.net",
    images: [
      {
        url: "https://lumobites.net/og-image.png",
        width: 1200,
        height: 630,
        alt: "Lumo Bites",
      }
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Lumo Bites - Lost Pets, Pet Adoption & Pet Sitters in Louisville, KY",
    description: "Post or search lost pets, meet adoptable pets from Partner Shelters, and find local ID-checked pet sitters. Free to join. Based in Louisville, Kentucky.",
    images: ["https://lumobites.net/og-image.png"],
  }
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let proEmail = '';
  try {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get('lumo_account_session')?.value;
    const verifiedSession = verifyAccountSessionToken(sessionToken);
    proEmail = verifiedSession?.email || '';
  } catch (err) {
    // Suppress cookie store errors during static / edge rendering
  }

  return (
    <html lang="en" className={plusJakarta.variable}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="Lumo Bites" />
        <meta httpEquiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
        <meta httpEquiv="Pragma" content="no-cache" />
        <meta httpEquiv="Expires" content="0" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  name: 'Lumo Bites',
                  url: 'https://lumobites.net',
                  logo: 'https://lumobites.net/Logo.png',
                  parentOrganization: { '@type': 'Organization', name: 'Premier Pet Nutrition LLC' },
                  areaServed: { '@type': 'City', name: 'Louisville, KY' },
                },
                {
                  '@type': 'WebSite',
                  name: 'Lumo Bites',
                  url: 'https://lumobites.net',
                  description: 'Lost pets, pet adoption and pet sitters in Louisville, Kentucky.',
                },
              ],
            }),
          }}
        />
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-MNH8TBZHHR"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-MNH8TBZHHR');
          `}
        </Script>
      </head>
      <body className={inter.className}>
        {/* Status bar background - solid opaque page background */}
        <div
          data-testid="status-bar-safe-area-strip"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            height: 'var(--lumo-safe-top, env(safe-area-inset-top, 0px))',
            backgroundColor: '#FFFFFF',
            zIndex: 999999,
            pointerEvents: 'none'
          }}
        />
        <MobileLongPressProtection />
        <TermsModal />
        <PwaRegister />
        <NativeLayoutRefresh />
        <PushManager />
        <PwaSplashScreen />
        <ScrollLockWhenModalOpen />
        <PwaInstallBanner />
        <Navbar initialEmail={proEmail} />
        <div 
          className="min-h-[calc(100vh-72px)] flex flex-col justify-between"
          style={{
            paddingTop: 'calc(var(--lumo-safe-top, env(safe-area-inset-top, 0px)) + 72px)'
          }}
        >
          <div className="flex-grow pb-28 lg:pb-8">
            {children}
          </div>
          <footer 
            className="w-full bg-[#FAF5EE] border-t border-[#DFD3C7] pt-8 lg:pb-8 px-4 text-center text-xs text-[#8B7E7D] mt-12"
            style={{
              paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 120px)'
            }}
          >
            <p>© {new Date().getFullYear()} Lumo Bites. All rights reserved.</p>
            <p className="mt-1 font-semibold text-[#8B5E3C]">
              Report inappropriate content: <a href="mailto:info@lumobitespet.com" className="underline hover:text-[#734A2E]">info@lumobitespet.com</a>
            </p>
            <div className="flex gap-4 items-center justify-center flex-wrap mt-3">
              <a href="/privacy" className="text-xs text-gray-500 hover:text-[#8B5E3C]">
                Privacy Policy
              </a>
              <a href="/terms" className="text-xs text-gray-500 hover:text-[#8B5E3C]">
                Terms of Service
              </a>
              <a href="/partnerships" className="text-xs text-gray-500 hover:text-[#8B5E3C]">
                Partnerships & Press
              </a>
              <Link href="/lost-pets/support" className="text-xs text-gray-500 hover:text-[#8B5E3C]">
                Support Our Mission
              </Link>
            </div>
          </footer>
        </div>
        <MobileBottomNav />
        <FeatureTour />
        <FloatingQRCode />
      </body>
    </html>
  );
}

