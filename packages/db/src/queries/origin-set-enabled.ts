import pg from 'pg';

export type OriginSetEnabledData = {
	enabled: boolean;
}

export type OriginSetEnabledParams = {
	id: string;
}

export type OriginSetEnabledResult = {
	id: string;
	website_id: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
	created_at: Date;
}

export async function originSetEnabled(client: pg.Client | pg.Pool | pg.PoolClient, data: OriginSetEnabledData, params: OriginSetEnabledParams): Promise<OriginSetEnabledResult> {
	const sql = `
	UPDATE allowed_origins SET enabled = $1 WHERE id = $2
	RETURNING id, website_id, origin, wildcard, enabled, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.enabled, params.id] })
		.then(res => mapArrayToOriginSetEnabledResult(res.rows[0]));
}

function mapArrayToOriginSetEnabledResult(data: any) {
	const result: OriginSetEnabledResult = {
		id: data[0],
		website_id: data[1],
		origin: data[2],
		wildcard: data[3] != null ? Boolean(data[3]) : data[3],
		enabled: data[4] != null ? Boolean(data[4]) : data[4],
		created_at: new Date(data[5])
	}
	return result;
}