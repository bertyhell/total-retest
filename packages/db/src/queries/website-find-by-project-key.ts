import pg from 'pg';

export type WebsiteFindByProjectKeyParams = {
	projectKey: string;
}

export type WebsiteFindByProjectKeyResult = {
	id: string;
	name: string;
	base_url: string;
	project_key: string;
	settings: any;
	created_at: Date;
	updated_at: Date;
}

export async function websiteFindByProjectKey(client: pg.Client | pg.Pool | pg.PoolClient, params: WebsiteFindByProjectKeyParams): Promise<WebsiteFindByProjectKeyResult[]> {
	const sql = `
	SELECT id, name, base_url, project_key, settings, created_at, updated_at
	FROM websites WHERE project_key = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.projectKey] })
		.then(res => res.rows.map(row => mapArrayToWebsiteFindByProjectKeyResult(row)));
}

function mapArrayToWebsiteFindByProjectKeyResult(data: any) {
	const result: WebsiteFindByProjectKeyResult = {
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