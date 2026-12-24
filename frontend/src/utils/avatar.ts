/**
 * Avatar & Initials Utilities
 * 
 * Generates consistent, deterministic initials and accessible colors
 * for users across the entire application without any photo upload.
 */

export function getInitials(name?: string | null): string {
  if (!name || typeof name !== 'string') return 'U';
  
  const clean = name.trim();
  if (!clean) return 'U';

  const parts = clean.split(/\s+/).filter(Boolean);

  if (parts.length === 1) {
    const single = parts[0];
    if (single.length === 1) return single.toUpperCase();
    return single.slice(0, 2).toUpperCase();
  }

  // If multi-word (e.g. "Vishnuvarthan P", "Arun Kumar S")
  // First word initial + last word initial
  const firstInitial = parts[0][0] || '';
  const lastInitial = parts[parts.length - 1][0] || '';
  const combined = `${firstInitial}${lastInitial}`.toUpperCase();

  return combined || 'U';
}

/**
 * Returns a stable, accessible gradient or color palette for an initials avatar
 * based on role or name string hashing.
 */
export function getAvatarColor(role?: string, name?: string): { background: string; color: string; border: string } {
  // Role-themed primary colors matching the institutional palette
  switch (role) {
    case 'ADMIN':
      return {
        background: 'linear-gradient(135deg, #071526 0%, #13315C 100%)',
        color: '#F5BD35',
        border: 'rgba(245, 189, 53, 0.45)',
      };
    case 'PRINCIPAL':
      return {
        background: 'linear-gradient(135deg, #13315C 0%, #1D4ED8 100%)',
        color: '#FFFFFF',
        border: 'rgba(147, 197, 253, 0.4)',
      };
    case 'DIRECTOR':
      return {
        background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 100%)',
        color: '#FFFFFF',
        border: 'rgba(153, 246, 228, 0.4)',
      };
    case 'HOD':
      return {
        background: 'linear-gradient(135deg, #064E3B 0%, #059669 100%)',
        color: '#FFFFFF',
        border: 'rgba(110, 231, 183, 0.4)',
      };
    case 'FACULTY':
      return {
        background: 'linear-gradient(135deg, #4C1D95 0%, #7C3AED 100%)',
        color: '#FFFFFF',
        border: 'rgba(196, 181, 253, 0.4)',
      };
    case 'STUDENT':
    default:
      return {
        background: 'linear-gradient(135deg, #0B2545 0%, #134074 100%)',
        color: '#FFFFFF',
        border: 'rgba(147, 197, 253, 0.35)',
      };
  }
}
