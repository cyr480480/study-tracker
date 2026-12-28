export function reply(value, status = 200, type = 'application/json; charset=utf-8') {
  return new Response(typeof value === 'string' ? value : JSON.stringify(value), {
    status, headers: { 'Content-Type':type, 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' }
  });
}
