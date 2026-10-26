import { API_BASE_URL } from '../constants/Config';

/**
 * Resolves media / evidence URLs for React Native <Image> components.
 * 
 * Works for both newly uploaded AND already-uploaded images:
 * 1. If the URL contains '/api/files/' (local server storage), it extracts the file path
 *    and attaches the active unit host origin (e.g. "https://hrmsu1.sleipl.com/api/files/...").
 *    This fixes all old images stored with localhost, private LAN IPs, http://, or relative paths!
 * 2. If it's a relative URL starting with '/', prepends the active API origin.
 * 3. If it points to localhost / 127.0.0.1, replaces the origin with the active API origin.
 * 4. If it's plain http:// on an external / S3 domain, upgrades to https:// to prevent mobile cleartext blocking.
 */
export function resolveMediaUrl(url: string | null | undefined): string {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed || trimmed === 'Image will be visible to the higher hierarchy') return '';

    const hostOrigin = API_BASE_URL.replace(/\/api\/?$/, ''); // e.g. "https://hrmsu1.sleipl.com" or "https://hrmsu2.sleipl.com"

    // 1. Any local file upload containing '/api/files/' (whether stored as relative, localhost, private IP, or http)
    const filesIndex = trimmed.indexOf('/api/files/');
    if (filesIndex !== -1) {
        const pathPart = trimmed.slice(filesIndex);
        return `${hostOrigin}${pathPart}`;
    }

    // 2. Any other relative URL starting with '/'
    if (trimmed.startsWith('/')) {
        return `${hostOrigin}${trimmed}`;
    }

    // 3. If it points to localhost or 127.0.0.1, replace origin with active API origin
    if (trimmed.includes('localhost:') || trimmed.includes('127.0.0.1:')) {
        return trimmed.replace(/^https?:\/\/[^\/]+/, hostOrigin);
    }

    // 4. If it's plain http:// on an external / S3 domain, upgrade to https://
    if (
        trimmed.startsWith('http://') &&
        !trimmed.includes('192.168.') &&
        !trimmed.includes('10.') &&
        !trimmed.includes('172.') &&
        !trimmed.includes('localhost')
    ) {
        return trimmed.replace(/^http:\/\//i, 'https://');
    }

    return trimmed;
}

export default resolveMediaUrl;
