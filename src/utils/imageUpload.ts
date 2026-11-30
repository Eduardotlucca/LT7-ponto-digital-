const SAFE_HTTPS_URL_RE = /^https:\/\/[^\s<>"'`]{3,}$/i;
const SAFE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_LENGTH = 180_000;

export function sanitizeCompanyLogoUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_LENGTH) return null;

  if (SAFE_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }

  if (SAFE_HTTPS_URL_RE.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return trimmed;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function isValidCompanyLogoInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return sanitizeCompanyLogoUrl(trimmed) !== null;
}

export function getInitials(label: string | null | undefined, fallback = 'LT'): string {
  const cleaned = (label ?? '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export async function resizeImageFileToLogoDataUrl(file: File, targetSize = 192): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um ficheiro de imagem válido (PNG, JPG ou WebP).');
  }
  if (file.type === 'image/svg+xml') {
    throw new Error('Para segurança, carregue um ficheiro PNG, JPG ou WebP.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('A imagem excede o limite de 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Navegador sem suporte para redimensionamento de imagem.');
    }

    ctx.clearRect(0, 0, targetSize, targetSize);
    const scale = Math.min(targetSize / img.naturalWidth, targetSize / img.naturalHeight);
    const drawWidth = Math.max(1, Math.round(img.naturalWidth * scale));
    const drawHeight = Math.max(1, Math.round(img.naturalHeight * scale));
    const dx = Math.round((targetSize - drawWidth) / 2);
    const dy = Math.round((targetSize - drawHeight) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawWidth, drawHeight);

    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= MAX_LOGO_LENGTH && SAFE_DATA_URL_RE.test(pngUrl)) {
      return pngUrl;
    }

    const webpUrl = canvas.toDataURL('image/webp', 0.88);
    if (webpUrl.length <= MAX_LOGO_LENGTH && SAFE_DATA_URL_RE.test(webpUrl)) {
      return webpUrl;
    }

    const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
    if (jpegUrl.length <= MAX_LOGO_LENGTH && SAFE_DATA_URL_RE.test(jpegUrl)) {
      return jpegUrl;
    }

    throw new Error('A imagem continuou demasiado grande após otimização. Use uma imagem menor.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
