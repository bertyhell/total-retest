import pg from 'pg';

export type OriginFindAnyEnabledParams = {
	origin: string;
}

export type OriginFindAnyEnabledResult = {
	website_id: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
}

export async function originFindAnyEnabled(client: pg.Client | pg.Pool | pg.PoolClient, params: OriginFindAnyEnabledParams): Promise<OriginFindAnyEnabledResult[]> {
	const sql = `
	SELECT o.website_id, o.origin, o.wildcard, o.enabled
	FROM allowed_origins o
	WHERE o.enabled = true AND (
	  o.origin = $1
	  OR (o.wildcard = true AND $1 LIKE replace(o.origin, '://*.', '://%.'))
	)
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.origin] })
		.then(res => res.rows.map(row => mapArrayToOriginFindAnyEnabledResult(row)));
}

function mapArrayToOriginFindAnyEnabledResult(data: any) {
	const result: OriginFindAnyEnabledResult = {
		website_id: data[0],
		origin: data[1],
		wildcard: data[2] != null ? Boolean(data[2]) : data[2],
		enabled: data[3] != null ? Boolean(data[3]) : data[3]
	}
	return result;
}