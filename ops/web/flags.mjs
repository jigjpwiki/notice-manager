// Explicit enable only: Cloudflare Text "true" or JSON boolean true.
export const enabled=value=>value===true||value==='true';
export function flagStatus(value){return {type:typeof value,enabled:enabled(value),legacyEnabled:value==='true'};}
