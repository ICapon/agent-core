import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { jsonbArray, jsonbObject, timestamptz } from './columns';
import { Organization, Restaurant, User } from './tenancy.entity';

export type MetaDataDeletionStatus = 'pending' | 'completed' | 'failed';

/**
 * A user's request, made from Facebook/Instagram settings, to delete the data Agent Core holds about them (Meta's
 * "Data Deletion Request" callback). `confirmationCode` is the public handle Meta shows the user; the status page
 * `/integrations/meta/data-deletion/status?code=` reads it. Only the app-scoped Meta user id is kept: no names or tokens.
 */
@Entity('meta_data_deletion_requests')
@Check('CK_meta_data_deletion_requests_status', `"status" IN ('pending','completed','failed')`)
@Index('IDX_meta_data_deletion_requests_user', ['metaUserId'])
export class MetaDataDeletionRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 32, unique: true })
  confirmationCode!: string;

  /** App-scoped user id from the signed_request. */
  @Column({ type: 'varchar', length: 64 })
  metaUserId!: string;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status!: MetaDataDeletionStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  requestedAt!: Date;

  @Column(timestamptz(true))
  completedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;
}

export type MetaConnectionStatus = 'pending' | 'connected' | 'error' | 'disconnected';
export type MetaTokenKind = 'system_user' | 'long_lived_user';
export type MetaAssetKind = 'page' | 'instagram_account' | 'ad_account';
export const META_ASSET_KINDS: readonly MetaAssetKind[] = ['page', 'instagram_account', 'ad_account'];

/**
 * A restaurant's Meta connection (KAN-282): one Facebook Login for Business authorization that unlocks its Page,
 * Instagram account and ad account. Unique per restaurant. Tokens are AES-256-GCM encrypted (AAD = connection id) and
 * only ever read inside the API: the agent never sees them.
 */
@Entity('meta_connections')
@Check('CK_meta_connections_status', `"status" IN ('pending','connected','error','disconnected')`)
@Index('UQ_meta_connections_restaurant', ['restaurantId'], { unique: true })
@Index('IDX_meta_connections_meta_user', ['metaUserId'])
export class MetaConnection {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_meta_connections_org' })
  organization?: Organization;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_meta_connections_restaurant' })
  restaurant?: Restaurant;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status!: MetaConnectionStatus;

  /** App-scoped Meta user id of whoever authorized; how Deauthorize / Data Deletion find this row. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  metaUserId!: string | null;

  @Column({ type: 'bytea', nullable: true })
  credentialsEncrypted!: Buffer | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  tokenKind!: MetaTokenKind | null;

  @Column(timestamptz(true))
  tokenExpiresAt!: Date | null;

  @Column(jsonbArray)
  grantedScopes!: string[];

  @Column({ type: 'uuid', nullable: true })
  connectedBy!: string | null;

  @Column(timestamptz(true))
  connectedAt!: Date | null;

  @Column(timestamptz(true))
  lastValidatedAt!: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

/** A Page, Instagram account or ad account the authorization exposes. The restaurant picks which ones Agent Core uses (`selected`). */
@Entity('meta_assets')
@Check('CK_meta_assets_kind', `"kind" IN ('page','instagram_account','ad_account')`)
@Index('UQ_meta_assets_connection_kind_external', ['connectionId', 'kind', 'externalId'], { unique: true })
export class MetaAsset {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  connectionId!: string;

  @ManyToOne(() => MetaConnection, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'connection_id', foreignKeyConstraintName: 'FK_meta_assets_connection' })
  connection?: MetaConnection;

  @Column({ type: 'varchar', length: 20 })
  kind!: MetaAssetKind;

  /** Meta's id (Page id, IG business account id, `act_<id>`). */
  @Column({ type: 'varchar', length: 64 })
  externalId!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'boolean', default: false })
  selected!: boolean;

  /** Page access token (encrypted, AAD = connection id). Only for `page`. */
  @Column({ type: 'bytea', nullable: true })
  tokenEncrypted!: Buffer | null;

  /** Non-secret extras: IG username, the Page an IG account hangs from, ad account currency/status. */
  @Column(jsonbObject)
  metadata!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/** `state` of the Meta OAuth flow: only its SHA-256 is stored; single use, bound to user and restaurant, short-lived. */
@Entity('meta_oauth_states')
export class MetaOauthState {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  stateHash!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_meta_oauth_states_user' })
  user?: User;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_meta_oauth_states_restaurant' })
  restaurant?: Restaurant;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id', foreignKeyConstraintName: 'FK_meta_oauth_states_org' })
  organization?: Organization;

  /** jti of the access token of the session that started the flow (traceability; the callback itself carries no cookie). */
  @Column({ type: 'varchar', length: 64 })
  sessionId!: string;

  @Column(timestamptz())
  expiresAt!: Date;

  @Column(timestamptz(true))
  usedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

export type MetaPostStatus = 'pending' | 'published' | 'failed';

/**
 * A post Agent Core published to a restaurant's Facebook Page. One row per approved proposal (`proposalId` unique): the row
 * is the idempotency key, so retrying an approval never posts twice. `pending` = the Graph call started and its outcome
 * is unknown (needs a human check of the Page); `published` carries Meta's post id.
 */
@Entity('meta_posts')
@Check('CK_meta_posts_status', `"status" IN ('pending','published','failed')`)
@Index('UQ_meta_posts_proposal', ['proposalId'], { unique: true })
@Index('IDX_meta_posts_restaurant', ['restaurantId', 'createdAt'])
export class MetaPost {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_meta_posts_restaurant' })
  restaurant?: Restaurant;

  /** Agent proposal (agent.change_proposals.id) that a person approved. No FK: it lives in the agent schema. */
  @Column({ type: 'uuid' })
  proposalId!: string;

  @Column({ type: 'varchar', length: 64 })
  pageId!: string;

  @Column({ type: 'text' })
  message!: string;

  /** Library image published with the post (photo post); `null` = text only. No FK: the library may purge it later. */
  @Column({ type: 'uuid', nullable: true })
  mediaAssetId!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status!: MetaPostStatus;

  @Column({ type: 'varchar', length: 128, nullable: true })
  externalPostId!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}

export type MetaCommentReplyStatus = 'pending' | 'sent' | 'failed';

/**
 * A reply Agent Core sent, as the Page, to a comment on one of its posts. One row per approved proposal (`proposalId`
 * unique) = the idempotency key, so retrying an approval never replies twice. `pending` = the Graph call started and its
 * outcome is unknown (needs a human check of the Page); `sent` carries the new comment's id.
 */
@Entity('meta_comment_replies')
@Check('CK_meta_comment_replies_status', `"status" IN ('pending','sent','failed')`)
@Index('UQ_meta_comment_replies_proposal', ['proposalId'], { unique: true })
@Index('IDX_meta_comment_replies_restaurant', ['restaurantId', 'createdAt'])
export class MetaCommentReply {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  restaurantId!: string;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_meta_comment_replies_restaurant' })
  restaurant?: Restaurant;

  /** Agent proposal (agent.change_proposals.id) that a person approved. No FK: it lives in the agent schema. */
  @Column({ type: 'uuid' })
  proposalId!: string;

  @Column({ type: 'varchar', length: 64 })
  pageId!: string;

  /** Meta id of the comment being answered. */
  @Column({ type: 'varchar', length: 160 })
  commentId!: string;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status!: MetaCommentReplyStatus;

  @Column({ type: 'varchar', length: 160, nullable: true })
  externalCommentId!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  lastError!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
