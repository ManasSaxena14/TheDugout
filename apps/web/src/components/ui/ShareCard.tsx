import { Download, MessageCircle, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  cardFileName,
  drawShareCard,
  type ShareCardSpec,
  whatsappLink,
} from '../../lib/share-card';
import { Button } from './Button';
import { Notice } from './Notice';
import { Sheet } from './Sheet';
import { Spinner } from './Spinner';

// Links styled as the secondary button, since a download or another app is a link, not an action
const linkButton =
  'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-stand px-5 text-body font-semibold whitespace-nowrap text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-[background-color,scale] duration-150 ease-snap hover:bg-tier active:scale-[0.97]';

const canShareFiles = (file: File) =>
  typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

export interface ShareCardChoice {
  spec: ShareCardSpec;
  // The text sent with the picture or the link
  message: string;
}

// A sheet with the card as a picture, ready to send to the league's group chat. On a phone the
// picture goes straight to WhatsApp through the system share sheet; on a computer it downloads,
// and the WhatsApp button sends the link with a line of text.
export function ShareCardSheet({
  card,
  onClose,
}: {
  card: ShareCardChoice | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={card !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Share to the group"
      description="A picture for WhatsApp or any group chat."
    >
      {card && <ShareCardPreview spec={card.spec} message={card.message} />}
    </Sheet>
  );
}

// One button for one card, drawn from the latest figures when pressed
export function ShareCardButton({
  label = 'Share',
  build,
  size = 'sm',
}: {
  label?: string;
  build: () => ShareCardChoice;
  size?: 'sm' | 'md';
}) {
  const [card, setCard] = useState<ShareCardChoice | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        size={size}
        icon={<Share2 className="size-4" aria-hidden />}
        onClick={() => setCard(build())}
      >
        {label}
      </Button>
      <ShareCardSheet card={card} onClose={() => setCard(null)} />
    </>
  );
}

function ShareCardPreview({ spec, message }: { spec: ShareCardSpec; message: string }) {
  const [card, setCard] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const link = window.location.href;
  const text = `${message}\n${link}`;

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    drawShareCard(spec, window.location.host).then(
      (blob) => {
        if (cancelled) return;
        const file = new File([blob], cardFileName(spec.title), { type: 'image/png' });
        url = URL.createObjectURL(file);
        setCard({ file, url });
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [spec]);

  async function shareFile(file: File) {
    setShareError(null);
    try {
      await navigator.share({ files: [file], text });
    } catch (error) {
      // Closing the share sheet is not a failure
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setShareError('Sharing did not work here. Download the picture and send it instead.');
    }
  }

  if (failed) {
    return <Notice tone="danger">The picture could not be drawn in this browser.</Notice>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="mx-auto aspect-[4/5] w-full max-w-72 overflow-hidden rounded-card bg-pit shadow-[inset_0_0_0_1px_var(--color-rail)]">
        {card ? (
          <img
            src={card.url}
            alt={`${spec.title}. ${spec.subtitle ?? ''}`}
            className="size-full object-cover"
          />
        ) : (
          <p className="flex size-full items-center justify-center gap-2 text-small text-haze">
            <Spinner /> Drawing the card…
          </p>
        )}
      </div>
      {shareError && <Notice tone="danger">{shareError}</Notice>}
      <div className="flex flex-wrap justify-center gap-2">
        {card && canShareFiles(card.file) && (
          <Button
            icon={<Share2 className="size-4" aria-hidden />}
            onClick={() => void shareFile(card.file)}
          >
            Share picture
          </Button>
        )}
        <a href={whatsappLink(text)} target="_blank" rel="noreferrer" className={linkButton}>
          <MessageCircle className="size-4" aria-hidden />
          Send link on WhatsApp
        </a>
        {card && (
          <a href={card.url} download={card.file.name} className={linkButton}>
            <Download className="size-4" aria-hidden />
            Download picture
          </a>
        )}
      </div>
    </div>
  );
}
