import type { SupabaseClient } from '@supabase/supabase-js';
// Versão DEMO: banco falso no navegador. Nenhum dado real, nenhum servidor.
const KEY = 'stockos-demo-v1';
const USER = { id: 'u1', email: 'demo@exemplo.com' };
const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString();

function seed(): any {
  const nomes: [string, number, string][] = [['Arroz 5kg', 48, 'PCT'], ['Feijão 1kg', 35, 'PCT'], ['Óleo de soja', 7, 'UN'],
    ['Leite em pó', 0, 'UN'], ['Papel A4', 22, 'CX'], ['Detergente', 60, 'UN'], ['Sabonete', 4, 'UN'], ['Caneta azul', 120, 'UN']];
  return {
    profiles: [{ ...USER, nickname: 'Demo', full_name: 'Usuário Demo', role: 'admin' }],
    produtos: nomes.map(([nome, quantidade, unidade], i) => ({ id: i + 1, nome, quantidade, unidade, codigo_barras: `789000000000${i}`, created_at: ago(30 - i) })),
    entradas_estoque: nomes.map(([, q], i) => ({ id: i + 1, produto_id: i + 1, quantidade: q + 10, motivo: 'Entrada Inicial', user_id: 'u1', data_entrada: ago(28 - i * 3) })),
    locais_saida: [{ id: 1, nome: 'Unidade Centro' }, { id: 2, nome: 'Unidade Norte' }],
    saidas_estoque: [1, 2, 3].map(i => ({ id: i, local_id: (i % 2) + 1, usuario_retirada: `Colaborador ${i}`, observacoes: '', user_id: 'u1', data_saida: ago(i * 4) })),
    itens_saida: [1, 2, 3].map(i => ({ id: i, saida_id: i, produto_id: i, produto_nome: nomes[i - 1][0], produto_codigo_barras: `789000000000${i - 1}`, quantidade: 5 })),
    devolucoes: [], itens_devolucao: [], logs_exclusao: [],
  };
}

let db: any;
try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { db = null; }
db = db || seed();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* sem armazenamento */ } };

const FK: Record<string, string> = { produtos: 'produto_id', locais_saida: 'local_id', saidas_estoque: 'saida_id', devolucoes: 'devolucao_id', itens_saida: 'item_saida_id' };
const DATA: Record<string, string> = { saidas_estoque: 'data_saida', devolucoes: 'data_devolucao', entradas_estoque: 'data_entrada', logs_exclusao: 'data_exclusao' };

// Resolve relações do tipo "apelido:tabela(colunas, ...)"
function embed(table: string, row: any, sel: string): any {
  const out = { ...row };
  const re = /(\w+):(\w+)\(/g;
  let m;
  while ((m = re.exec(sel))) {
    let depth = 1, i = re.lastIndex;
    while (depth) { if (sel[i] === '(') depth++; if (sel[i] === ')') depth--; i++; }
    const [, alias, t] = m, inner = sel.slice(re.lastIndex, i - 1);
    const up = FK[t];
    out[alias] = up && up in row
      ? (db[t].find((r: any) => r.id === row[up]) ? embed(t, db[t].find((r: any) => r.id === row[up]), inner) : null)
      : db[t].filter((r: any) => r[FK[table]] === row.id).map((r: any) => embed(t, r, inner));
    re.lastIndex = i;
  }
  return out;
}

export function insert(table: string, data: any) {
  const rows = (Array.isArray(data) ? data : [data]).map(d => {
    const id = Math.max(0, ...db[table].map((r: any) => r.id)) + 1;
    const now = new Date().toISOString();
    const row: any = { id, created_at: now, user_id: 'u1', ...d };
    if (DATA[table]) row[DATA[table]] = row[DATA[table]] || now;
    if (table === 'devolucoes') row.comprovante_numero = `DEV-${now.slice(0, 10).replace(/-/g, '')}-${String(id).padStart(5, '0')}`;
    db[table].push(row);
    return row;
  });
  save();
  return rows;
}

class Query {
  filters: ((r: any) => boolean)[] = [];
  op = 'select'; payload: any; sel = '*'; one = false; sort?: [string, boolean];
  table: string;
  constructor(table: string) { this.table = table; }
  select(s = '*') { this.sel = s; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: any) { this.filters.push(r => String(r[c]) === String(v)); return this; }
  in(c: string, v: any[]) { this.filters.push(r => v.includes(r[c])); return this; }
  order(c: string, o?: { ascending: boolean }) { this.sort = [c, o?.ascending ?? true]; return this; }
  single() { this.one = true; return this; }
  run() {
    const match = (r: any) => this.filters.every(f => f(r));
    let rows: any[];
    if (this.op === 'insert') rows = insert(this.table, this.payload);
    else {
      rows = db[this.table].filter(match);
      if (this.op === 'update') { rows.forEach(r => Object.assign(r, this.payload)); save(); }
      if (this.op === 'delete') { db[this.table] = db[this.table].filter((r: any) => !match(r)); save(); }
    }
    if (this.sort) {
      const [c, asc] = this.sort;
      rows = [...rows].sort((a, b) => String(a[c]).localeCompare(String(b[c])) * (asc ? 1 : -1));
    }
    const data = rows.map(r => embed(this.table, r, this.sel));
    return { data: this.one ? data[0] ?? null : data, error: null };
  }
  then(ok: (v: any) => any, fail?: (e: any) => any) { return Promise.resolve().then(() => this.run()).then(ok, fail); }
}

const SKEY = KEY + '-sessao';
let listener: (e: string, s: any) => void = () => {};
const session = () => (sessionStorage.getItem(SKEY) ? { user: USER, access_token: 'demo' } : null);

const demo = {
  from: (t: string) => new Query(t),
  rpc: async (_: string, p: any) => {
    const prod = db.produtos.find((r: any) => r.id === p.p_produto_id);
    if (!prod || prod.quantidade < p.p_quantidade) return { error: { message: 'Estoque insuficiente' } };
    prod.quantidade -= p.p_quantidade; save();
    return { error: null };
  },
  auth: {
    getSession: async () => ({ data: { session: session() }, error: null }),
    onAuthStateChange: (cb: typeof listener) => { listener = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async () => {
      sessionStorage.setItem(SKEY, '1');
      listener('SIGNED_IN', session());
      return { data: { session: session(), user: USER }, error: null };
    },
    signOut: async () => { sessionStorage.removeItem(SKEY); listener('SIGNED_OUT', null); return { error: null }; },
  },
};

export const supabase = demo as unknown as SupabaseClient<any, any, any>;

export function devolver({ saida_id, observacao, itens }: any) {
  for (const it of itens) {
    const orig = db.itens_saida.find((r: any) => r.id === it.item_saida_id && r.saida_id === saida_id);
    const ja = db.itens_devolucao.filter((r: any) => r.item_saida_id === it.item_saida_id).reduce((a: number, r: any) => a + r.quantidade_devolvida, 0);
    if (!orig || it.quantidade_devolvida <= 0 || it.quantidade_devolvida > orig.quantidade - ja) return { error: 'Quantidade de devolução inválida.' };
  }
  const [dev] = insert('devolucoes', { saida_id, observacao });
  for (const it of itens) {
    const prod = db.produtos.find((r: any) => r.id === it.produto_id);
    if (prod) prod.quantidade += it.quantidade_devolvida;
    insert('itens_devolucao', { ...it, devolucao_id: dev.id, produto_nome: prod?.nome, produto_codigo_barras: prod?.codigo_barras });
  }
  return { success: true, devolucao_id: dev.id, comprovante_numero: dev.comprovante_numero };
}
