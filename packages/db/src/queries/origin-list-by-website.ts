import pg from 'pg';

export type OriginListByWebsiteParams = {
	websiteId: string;
}

export type OriginListByWebsiteResult = {
	id: string;
	website_id: string;
	origin: string;
	wildcard: boolean;
	enabled: boolean;
	created_at: Date;
}

export async function originListByWebsite(client: pg.Client | pg.Pool | pg.PoolClient, params: OriginListByWebsiteParams): Promise<OriginListByWebsiteResult[]> {
	const sql = `
	SELECT id, website_id, origin, wildcard, enabled, created_at
	FROM allowed_origins WHERE website_id = $1 ORDER BY origin
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToOriginListByWebsiteResult(row)));
}

function mapArrayToOriginListByWebsiteResult(data: any) {
	const result: OriginListByWebsiteResult = {
		id: data[0],
		website_id: data[1],
		origin: data[2],
		wildcard: data[3] != null ? Boolean(data[3]) : data[3],
		enabled: data[4] != null ? Boolean(data[4]) : data[4],
		created_at: new Date(data[5])
	}
	return result;
}