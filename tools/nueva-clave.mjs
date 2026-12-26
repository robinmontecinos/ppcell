// Crea una clave personal de extensión para alguien de la comunidad.
// node tools/nueva-clave.mjs "Nombre de la persona"
// Genera la clave, la guarda en .secretos/claves.txt e imprime el SQL para registrarla en Supabase
// (pégalo en el SQL Editor del proyecto Pokecell, o se ejecuta solo si el dashboard está abierto en el Chrome de depuración).
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const nombre = (process.argv[2] || '').trim();
if (!nombre) { console.error('Uso: node tools/nueva-clave.mjs "Nombre de la persona"'); process.exit(1); }
const clave = 'ppc_' + randomBytes(24).toString('hex');
const sql = `insert into public.claves_extension (nombre, hash) values ('${nombre.replace(/'/g, "''")}', extensions.crypt('${clave}', extensions.gen_salt('bf', 8))) returning id, nombre;`;
appendFileSync(new URL('../.secretos/claves.txt', import.meta.url), `\n${nombre.replace(/[=\r\n]/g, ' ')}=${clave}`);

console.log(`Clave para ${nombre}:\n\n  ${clave}\n`);
try {
  const out = execFileSync('node', [fileURLToPath(new URL('./sql.mjs', import.meta.url)), '-e', sql], { encoding: 'utf8' });
  console.log('Registrada en Supabase:', out.trim());
} catch {
  console.log('No pude registrarla automáticamente. Pega esto en el SQL Editor de Supabase:\n');
  console.log(sql);
}
console.log('\nPara desactivarla después:  update public.claves_extension set activa = false where nombre = \'' + nombre.replace(/'/g, "''") + '\';');
