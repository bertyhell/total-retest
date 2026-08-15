import pg from 'pg';

export type ChannelFindByIdParams = {
	id: string;
}

export type ChannelFindByIdResult = {
	id: string;
	website_id: string;
	name: string;
	kind: string;
	url_encrypted: string;
	url_preview: string;
	events: string[];
	min_failures: number;
	enabled: boolean;
	created_at: Date;
}

export async function channelFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: ChannelFindByIdParams): Promise<ChannelFindByIdResult | null> {
	const sql = `
	SELECT id, website_id, name, kind, url_encrypted, url_preview, events,
	       min_failures, enabled, created_at
	FROM notification_channels WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.length > 0 ? mapArrayToChannelFindByIdResult(res.rows[0]) : null);
}

function mapArrayToChannelFindByIdResult(data: any) {
	const result: ChannelFindByIdResult = {
		id: data[0],
		website_id: data[1],
		name: data[2],
		kind: data[3],
		url_encrypted: data[4],
		url_preview: data[5],
		events: data[6],
		min_failures: data[7],
		enabled: data[8] != null ? Boolean(data[8]) : data[8],
		created_at: new Date(data[9])
	}
	return result;
}