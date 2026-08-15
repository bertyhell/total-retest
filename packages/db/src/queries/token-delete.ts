import pg from 'pg';

export type TokenDeleteParams = {
	id: string;
	userId: string;
}

export type TokenDeleteResult = {
	id: string;
}

export async function tokenDelete(client: pg.Client | pg.Pool | pg.PoolClient, params: TokenDeleteParams): Promise<TokenDeleteResult> {
	const sql = `
	DELETE FROM api_tokens WHERE id = $1 AND user_id = $2 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id, params.userId] })
		.then(res => mapArrayToTokenDeleteResult(res.rows[0]));
}

function mapArrayToTokenDeleteResult(data: any) {
	const result: TokenDeleteResult = {
		id: data[0]
	}
	return result;
}