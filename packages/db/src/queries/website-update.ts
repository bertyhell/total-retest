import pg from 'pg';

export type WebsiteUpdateData = {
	name: string;
	baseUrl: string;
	settings: any;
}

export type WebsiteUpdateParams = {
	id: string;
}

export type WebsiteUpdateResult = {
	id: string;
	name: string;
	base_url: string;
	project_key: string;
	settings: any;
	created_at: Date;
	updated_at: Date;
}

export async function websiteUpdate(client: pg.Client | pg.Pool | pg.PoolClient, data: WebsiteUpdateData, params: WebsiteUpdateParams): Promise<WebsiteUpdateResult> {
	const sql = `
	UPDATE websites
	SET name = $1, base_url = $2, settings = $3, updated_at = now()
	WHERE id = $4
	RETURNING id, name, base_url, project_key, settings, created_at, updated_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.name, data.baseUrl, data.settings, params.id] })
		.then(res => mapArrayToWebsiteUpdateResult(res.rows[0]));
}

function mapArrayToWebsiteUpdateResult(data: any) {
	const result: WebsiteUpdateResult = {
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