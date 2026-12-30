/**
 * Territorio de SAP (OCRD."Territory") del usuario: el code_regional del token de Keycloak.
 * Si el token no lo trae se usa el 2, como hizo siempre /salas.
 */
export function territorioDe(user: any): number {
  return parseInt(user?.codeRegional ?? user?.territorio ?? '2', 10) || 2;
}
