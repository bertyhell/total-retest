import pg from 'pg';

export type TokenFindByHashParams = {
	tokenHash: string;
}

export type TokenFindByHashResult = {
	id: string;
	user_id: string;
	label: string;
	expires_at: Date | null;
	email: string;
	role: string;
}

export async function tokenFindByHash(client: pg.Client | pg.Pool | pg.PoolClient, params: TokenFindByHashParams): Promise<TokenFindByHashResult[]> {
	const sql = `
	SELECT t.id, t.user_id, t.label, t.expires_at, u.email, u.role
	FROM api_tokens t JOIN users u ON u.id = t.user_id
	WHERE t.token_hash = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.tokenHash] })
		.then(res => res.rows.map(row => mapArrayToTokenFindByHashResult(row)));
}

function mapArrayToTokenFindByHashResult(data: any) {
	const result: TokenFindByHashResult = {
		id: data[0],
		user_id: data[1],
		label: data[2],
		expires_at: data[3] != null ? new Date(data[3]) : data[3],
		email: data[4],
		role: data[5]
	}
	return result;
}