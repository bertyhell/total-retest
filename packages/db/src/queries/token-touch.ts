import pg from 'pg';

export type TokenTouchParams = {
	id: string;
}

export type TokenTouchResult = {
	id: string;
}

export async function tokenTouch(client: pg.Client | pg.Pool | pg.PoolClient, params: TokenTouchParams): Promise<TokenTouchResult> {
	const sql = `
	UPDATE api_tokens SET last_used_at = now() WHERE id = $1 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToTokenTouchResult(res.rows[0]));
}

function mapArrayToTokenTouchResult(data: any) {
	const result: TokenTouchResult = {
		id: data[0]
	}
	return result;
}