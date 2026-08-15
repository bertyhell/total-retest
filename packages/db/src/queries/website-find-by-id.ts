import pg from 'pg';

export type WebsiteFindByIdParams = {
	id: string;
}

export type WebsiteFindByIdResult = {
	id: string;
	name: string;
	base_url: string;
	project_key: string;
	settings: any;
	created_at: Date;
	updated_at: Date;
}

export async function websiteFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: WebsiteFindByIdParams): Promise<WebsiteFindByIdResult[]> {
	const sql = `
	SELECT id, name, base_url, project_key, settings, created_at, updated_at
	FROM websites WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.map(row => mapArrayToWebsiteFindByIdResult(row)));
}

function mapArrayToWebsiteFindByIdResult(data: any) {
	const result: WebsiteFindByIdResult = {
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