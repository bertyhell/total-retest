import pg from 'pg';

export type ChannelListByWebsiteParams = {
	websiteId: string;
}

export type ChannelListByWebsiteResult = {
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

export async function channelListByWebsite(client: pg.Client | pg.Pool | pg.PoolClient, params: ChannelListByWebsiteParams): Promise<ChannelListByWebsiteResult[]> {
	const sql = `
	SELECT id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
	FROM notification_channels WHERE website_id = $1 ORDER BY name
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToChannelListByWebsiteResult(row)));
}

function mapArrayToChannelListByWebsiteResult(data: any) {
	const result: ChannelListByWebsiteResult = {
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