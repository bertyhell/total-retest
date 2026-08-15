import pg from 'pg';

export type OriginInsertParams = {
	websiteId: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
}

export type OriginInsertResult = {
	id: string;
	website_id: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
	created_at: Date;
}

export async function originInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: OriginInsertParams): Promise<OriginInsertResult> {
	const sql = `
	INSERT INTO allowed_origins (website_id, origin, wildcard, enabled)
	VALUES ($1, $2, $3, $4)
	RETURNING id, website_id, origin, wildcard, enabled, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.origin, params.wildcard, params.enabled] })
		.then(res => mapArrayToOriginInsertResult(res.rows[0]));
}

function mapArrayToOriginInsertResult(data: any) {
	const result: OriginInsertResult = {
		id: data[0],
		website_id: data[1],
		origin: data[2],
		wildcard: data[3] != null ? Boolean(data[3]) : data[3],
		enabled: data[4] != null ? Boolean(data[4]) : data[4],
		created_at: new Date(data[5])
	}
	return result;
}