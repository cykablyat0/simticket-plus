import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
	/* config options here */
	//output: 'export',
	images: { unoptimized: true },
	basePath: '/simticket',
	serverExternalPackages: ['pdfjs-dist'],
	//assetPrefix: '/simticket',
	eslint: {
		ignoreDuringBuilds: true,
	},
	compress: true,
};

export default nextConfig;
