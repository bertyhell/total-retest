import pg from 'pg';

export type WebsiteInsertParams = {
	name: string;
	baseUrl: string;
	projectKey: string;
	settings: any;
}

export type WebsiteInsertResult = {
	id: string;
	name: string;
	base_url: string;
	project_key: string;
	settings: any;
	created_at: Date;
	updated_at: Date;
}

export async function websiteInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: WebsiteInsertParams): Promise<WebsiteInsertResult> {
	const sql = `
	INSERT INTO websites (name, base_url, project_key, settings)
	VALUES ($1, $2, $3, $4)
	RETURNING id, name, base_url, project_key, settings, created_at, updated_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.name, params.baseUrl, params.projectKey, params.settings] })
		.then(res => mapArrayToWebsiteInsertResult(res.rows[0]));
}

function mapArrayToWebsiteInsertResult(data: any) {
	const result: WebsiteInsertResult = {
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