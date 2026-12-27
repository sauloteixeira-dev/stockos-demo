import { devolver } from '../lib/supabase';

export const API_URL = '';

// Versão DEMO: a única rota de escrita usada é /devolucoes
export const authenticatedFetch = async (_endpoint: string, options: RequestInit = {}) => {
    const result = devolver(JSON.parse(String(options.body)));
    return new Response(JSON.stringify(result), { status: result.error ? 400 : 201 });
};
