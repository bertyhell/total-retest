import pg from 'pg';

export type OriginListEnabledForKeyParams = {
	projectKey: string;
}

export type OriginListEnabledForKeyResult = {
	id: string;
	website_id: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
}

export async function originListEnabledForKey(client: pg.Client | pg.Pool | pg.PoolClient, params: OriginListEnabledForKeyParams): Promise<OriginListEnabledForKeyResult[]> {
	const sql = `
	SELECT o.id, o.website_id, o.origin, o.wildcard, o.enabled
	FROM allowed_origins o JOIN websites w ON w.id = o.website_id
	WHERE w.project_key = $1 AND o.enabled = true
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.projectKey] })
		.then(res => res.rows.map(row => mapArrayToOriginListEnabledForKeyResult(row)));
}

function mapArrayToOriginListEnabledForKeyResult(data: any) {
	const result: OriginListEnabledForKeyResult = {
		id: data[0],
		website_id: data[1],
		origin: data[2],
		wildcard: data[3] != null ? Boolean(data[3]) : data[3],
		enabled: data[4] != null ? Boolean(data[4]) : data[4]
	}
	return result;
}