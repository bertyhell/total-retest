import pg from 'pg';

export type TokenListParams = {
	userId: string;
}

export type TokenListResult = {
	id: string;
	label: string;
	prefix: string;
	last_used_at: Date | null;
	expires_at: Date | null;
	created_at: Date;
}

export async function tokenList(client: pg.Client | pg.Pool | pg.PoolClient, params: TokenListParams): Promise<TokenListResult[]> {
	const sql = `
	SELECT id, label, prefix, last_used_at, expires_at, created_at
	FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.userId] })
		.then(res => res.rows.map(row => mapArrayToTokenListResult(row)));
}

function mapArrayToTokenListResult(data: any) {
	const result: TokenListResult = {
		id: data[0],
		label: data[1],
		prefix: data[2],
		last_used_at: data[3] != null ? new Date(data[3]) : data[3],
		expires_at: data[4] != null ? new Date(data[4]) : data[4],
		created_at: new Date(data[5])
	}
	return result;
}