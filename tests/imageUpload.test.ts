import { describe, expect, it } from 'vitest';
import {
  getInitials,
  isValidCompanyLogoInput,
  sanitizeCompanyLogoUrl,
} from '../src/utils/imageUpload';

describe('Validação e monogramas de logótipo de empresa', () => {
  it('aceita URLs HTTPS seguros e data URLs base64 de imagem', () => {
    const httpsUrl = 'https://lh3.googleusercontent.com/a/example-photo';
    expect(sanitizeCompanyLogoUrl(`  ${httpsUrl}  `)).toBe(httpsUrl);

    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAY=';
    expect(sanitizeCompanyLogoUrl(pngDataUrl)).toBe(pngDataUrl);

    const webpDataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBE=';
    expect(sanitizeCompanyLogoUrl(webpDataUrl)).toBe(webpDataUrl);
  });

  it('rejeita esquemas inseguros e SVG em base64', () => {
    expect(sanitizeCompanyLogoUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeCompanyLogoUrl('http://insecure.example.com/logo.png')).toBeNull();
    expect(sanitizeCompanyLogoUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(sanitizeCompanyLogoUrl('   ')).toBeNull();
    expect(sanitizeCompanyLogoUrl(null)).toBeNull();
  });

  it('valida corretamente entradas opcionais de logótipo', () => {
    expect(isValidCompanyLogoInput('')).toBe(true);
    expect(isValidCompanyLogoInput('https://cdn.empresa.pt/logo.png')).toBe(true);
    expect(isValidCompanyLogoInput('http://cdn.empresa.pt/logo.png')).toBe(false);
    expect(isValidCompanyLogoInput('javascript:void(0)')).toBe(false);
  });

  it('gera iniciais com fallback limpo', () => {
    expect(getInitials('Lucas Torres')).toBe('LT');
    expect(getInitials('Construções Atlântico Lda')).toBe('CL');
    expect(getInitials('LT7')).toBe('LT');
    expect(getInitials('   ', 'EM')).toBe('EM');
  });
});
