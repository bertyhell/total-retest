import pg from 'pg';

export type WebsiteListResult = {
	id: string;
	name: string;
	base_url: string;
	project_key: string;
	settings: any;
	created_at: Date;
	updated_at: Date;
}

export async function websiteList(client: pg.Client | pg.Pool | pg.PoolClient): Promise<WebsiteListResult[]> {
	const sql = `
	SELECT id, name, base_url, project_key, settings, created_at, updated_at
	FROM websites ORDER BY name
	
	`
	return client.query({ text: sql, rowMode: 'array' })
		.then(res => res.rows.map(row => mapArrayToWebsiteListResult(row)));
}

function mapArrayToWebsiteListResult(data: any) {
	const result: WebsiteListResult = {
		id: data[0],
		name: data[1],
		base_url: data[2],
		project_key: data[3],
		settings: data[4],
		created_at: new Date(data[5]),
		updated_at: new Date(data[6])
	}
	return result;
}