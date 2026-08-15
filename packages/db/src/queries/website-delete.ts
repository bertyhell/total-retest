import pg from 'pg';

export type WebsiteDeleteParams = {
	id: string;
}

export type WebsiteDeleteResult = {
	id: string;
}

export async function websiteDelete(client: pg.Client | pg.Pool | pg.PoolClient, params: WebsiteDeleteParams): Promise<WebsiteDeleteResult> {
	const sql = `
	DELETE FROM websites WHERE id = $1 RETURNING id
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => mapArrayToWebsiteDeleteResult(res.rows[0]));
}

function mapArrayToWebsiteDeleteResult(data: any) {
	const result: WebsiteDeleteResult = {
		id: data[0]
	}
	return result;
}