// Scope opaque selectors to the authenticated owner and environment. Native IDs
// may contain a WhatsApp JID and must stay on the server.
export async function destinationSelector(environment,ownerId,nativeId){
 const bytes=new TextEncoder().encode(JSON.stringify([environment,ownerId,nativeId]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  byte=>byte.toString(16).padStart(2,'0')).join('');
}
