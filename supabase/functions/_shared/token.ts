// The shared token the database sends to the delivery functions (Vault "delivery_token",
// function secret DELIVERY_TOKEN). Compared in constant time, so it cannot be guessed one
// character at a time.
export function sameToken(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export function deliveryAllowed(request: Request, token: string | undefined): boolean {
  return (
    !!token && token.length >= 32 && sameToken(request.headers.get('x-delivery-token') ?? '', token)
  );
}
