import pg from 'pg';

export type TokenInsertParams = {
	userId: string;
	label: string;
	prefix: string;
	tokenHash: string;
	expiresAt: Date | null;
}

export type TokenInsertResult = {
	id: string;
	label: string;
	prefix: string;
	expires_at: Date | null;
	created_at: Date;
}

export async function tokenInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: TokenInsertParams): Promise<TokenInsertResult> {
	const sql = `
	INSERT INTO api_tokens (user_id, label, prefix, token_hash, expires_at)
	VALUES ($1, $2, $3, $4, $5)
	RETURNING id, label, prefix, expires_at, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.userId, params.label, params.prefix, params.tokenHash, params.expiresAt] })
		.then(res => mapArrayToTokenInsertResult(res.rows[0]));
}

function mapArrayToTokenInsertResult(data: any) {
	const result: TokenInsertResult = {
		id: data[0],
		label: data[1],
		prefix: data[2],
		expires_at: data[3] != null ? new Date(data[3]) : data[3],
		created_at: new Date(data[4])
	}
	return result;
}