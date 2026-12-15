const qa = 'https://qa.biblioteca.browns.studio';
const issuer = 'https://mcp-qa.biblioteca.browns.studio/api/biblioteca-oauth';
const mcp = new URL(issuer).origin;
export async function pilotHealth(request = fetch) {
  const checks = [
    ['Guía',qa+'/chatgpt',200],
    ['Planes',qa+'/checkout',200],
    ['Biblioteca privada',qa+'/api/library/overview',401],
    ['Panel aislado',qa+'/api/billing/founder/metrics',404],
    ['Pagos aislados',qa+'/api/billing/portal',404],
    ['OAuth',mcp+'/.well-known/oauth-authorization-server',200,
      data => data.issuer===issuer && data.token_endpoint===issuer+'/token'
        && data.authorization_endpoint===issuer+'/auth' && data.registration_endpoint===issuer+'/reg'
        && data.code_challenge_methods_supported?.includes('S256')
        && data.grant_types_supported?.includes('refresh_token')
        && ['library:read','library:write','offline_access'].every(scope=>data.scopes_supported?.includes(scope))],
    ['MCP',mcp+'/.well-known/oauth-protected-resource/api/mcp',200,
      data => data.resource===mcp+'/api/mcp' && data.authorization_servers?.includes(issuer)],
  ];
  return Promise.all(checks.map(async ([label,url,expected,validate])=>{
    const start=Date.now();
    let ok=false;
    try {
      const response=await request(url,{redirect:'manual',signal:AbortSignal.timeout(4500)});
      if(validate) ok=response.status===expected && !!validate(await response.json());
      else {
        ok=response.status===expected && (expected!==200 || !!response.headers.get('content-type')?.includes('text/html'));
        await response.body?.cancel();
      }
    } catch { /* Only the check label, duration and result leave the monitor. */ }
    return {label,ok,ms:Date.now()-start};
  }));
}
