
'use client';

import * as React from 'react';
import './globals.css';
import RootLayoutShell from '@neup/components/layout/RootLayout';

import identityConfig from '@base/identity.json';
import assetsConfig from '@base/assets.json';
import designConfig from '@base/design.json';
import applicationConfig from '@base/application.json';

import {
  getApplicationRadius,
  getGoogleFontUrl,
} from '@base/application';

const appBasePath = applicationConfig.basepath;

const appInterface = {
  borderRadius: 'large' as const,
  boxShadow: '0 1px 4px rgba(51, 51, 0, 0.12)',
  fontSize: '14px',
  lineHeight: '1.5',
};

const appFont = {
  primaryFont: designConfig.typography.fontFamily.primary,
  secondaryFont: designConfig.typography.fontFamily.secondary,
};

const FacebookSdkLoader = () => {
  React.useEffect(() => {
    if (typeof document === 'undefined') return;

    let root = document.getElementById('fb-root');

    if (!root) {
      root = document.createElement('div');
      root.id = 'fb-root';
      document.body.prepend(root);
    }

    if (!document.getElementById('facebook-jssdk')) {
      const script = document.createElement('script');
      script.id = 'facebook-jssdk';
      script.async = true;
      script.defer = true;
      script.crossOrigin = 'anonymous';
      script.src =
        'https://connect.facebook.net/en_US/sdk.js#xfbml=1&version=v25.0&appId=1460023928746399';

      document.body.appendChild(script);
    }
  }, []);

  return null;
};

const ClientErrorReporter = () => {
  React.useEffect(() => {
    const report = (payload: Record<string, unknown>) => {
      void fetch(`${appBasePath}/api/log-error`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => undefined);
    };

    const onError = (event: ErrorEvent) =>
      report({
        source: 'window.error',
        message: event.message,
        stack: event.error?.stack,
        filename: event.filename,
        lineNumber: event.lineno,
        columnNumber: event.colno,
      });

    const onRejection = (event: PromiseRejectionEvent) =>
      report({
        source: 'window.unhandledrejection',
        message:
          event.reason instanceof Error
            ? event.reason.message
            : String(event.reason),
        stack:
          event.reason instanceof Error
            ? event.reason.stack
            : undefined,
      });

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const appName = identityConfig.name;
  const appDescription = identityConfig.description;

  const primaryFont =
    appFont.primaryFont ?? 'ui-sans-serif, system-ui, sans-serif';

  const secondaryFont = appFont.secondaryFont ?? primaryFont;

  const googleFontUrl = getGoogleFontUrl(appFont);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>{appName}</title>

        <meta name="description" content={appDescription} />

        <link rel="icon" href={assetsConfig.favicon.path} />

        {googleFontUrl && (
          <link rel="stylesheet" href={googleFontUrl} />
        )}
      </head>

      <body
        className="font-body antialiased"
        style={{
          fontFamily: primaryFont,
          fontSize: appInterface.fontSize,
          lineHeight: appInterface.lineHeight,

          '--font-primary': primaryFont,
          '--font-secondary': secondaryFont,

          '--radius': getApplicationRadius(appInterface.borderRadius),
          '--box-shadow': appInterface.boxShadow,
        } as React.CSSProperties}
      >
        <FacebookSdkLoader />
        <ClientErrorReporter />

        <RootLayoutShell>{children}</RootLayoutShell>
      </body>
    </html>
  );
}
