import type { Metadata } from 'next';
import './globals.css';
import App from './app';
import { LocaleProvider } from '@/utils/hooks/useLocale';
import { GoogleAnalytics } from '@next/third-parties/google';

export const metadata: Metadata = {
	title: 'simticket',
	description: 'simticket',
};

export default async function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="zh">
			<body className="antialiased">
				<LocaleProvider>
					<App>{children}</App>
				</LocaleProvider>
				<GoogleAnalytics gaId="G-2QPFFFRRK3" />
			</body>
		</html>
	);
}
