import pg from 'pg';

export type OriginDeleteParams = {
	id: string;
}

export type OriginDeleteResult = {
	id: string;
}

export async function originDelete(client: pg.Client | pg.Pool | pg.PoolClient, params: OriginDeleteParams): Promise<OriginDeleteResult> {
	const sql = `
	DELETE FROM allowed_origins WHERE id = $1 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToOriginDeleteResult(res.rows[0]));
}

function mapArrayToOriginDeleteResult(data: any) {
	const result: OriginDeleteResult = {
		id: data[0]
	}
	return result;
}