import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCodeDisplayProps {
  value: string;
  size?: number;
  label?: string;
  showDownload?: boolean;
  downloadName?: string;
}

export function QrCodeDisplay({
  value,
  size = 128,
  label,
  showDownload = false,
  downloadName = 'bridalvault-qr.png',
}: QrCodeDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#211D19',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="bg-[#F3EDE3] border border-[#DED4C5] flex items-center justify-center text-xs text-[#6E6357]"
      >
        QR
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <img
        src={dataUrl}
        alt={label || `QR code for ${value}`}
        width={size}
        height={size}
        className="border border-[#DED4C5] bg-white p-1"
      />
      {label && <span className="font-mono text-xs text-[#3E362E] tracking-tight">{label}</span>}
      {showDownload && (
        <a
          href={dataUrl}
          download={downloadName}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#211D19] underline underline-offset-4 hover:text-[#8C6D38] whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Download QR card
        </a>
      )}
    </div>
  );
}
