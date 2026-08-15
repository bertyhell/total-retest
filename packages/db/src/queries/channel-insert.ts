import pg from 'pg';

export type ChannelInsertParams = {
	websiteId: string;
	name: string;
	kind: string;
	urlEncrypted: string;
	urlPreview: string;
	events: string[];
	minFailures: number;
	enabled: boolean;
}

export type ChannelInsertResult = {
	id: string;
	website_id: string;
	name: string;
	kind: string;
	url_preview: string;
	events: string[];
	min_failures: number;
	enabled: boolean;
	created_at: Date;
}

export async function channelInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: ChannelInsertParams): Promise<ChannelInsertResult> {
	const sql = `
	INSERT INTO notification_channels (website_id, name, kind, url_encrypted, url_preview,
	                                   events, min_failures, enabled)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	RETURNING id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.name, params.kind, params.urlEncrypted, params.urlPreview, [...params.events], params.minFailures, params.enabled] })
		.then(res => mapArrayToChannelInsertResult(res.rows[0]));
}

function mapArrayToChannelInsertResult(data: any) {
	const result: ChannelInsertResult = {
		id: data[0],
		website_id: data[1],
		name: data[2],
		kind: data[3],
		url_preview: data[4],
		events: data[5],
		min_failures: data[6],
		enabled: data[7] != null ? Boolean(data[7]) : data[7],
		created_at: new Date(data[8])
	}
	return result;
}