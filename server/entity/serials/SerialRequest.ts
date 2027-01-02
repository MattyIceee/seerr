import { MediaRequest } from '@server/entity/MediaRequest';
import { DbAwareColumn, resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * What a manga or comic request asks for (fork), like `season_request` for TV: a unit range, extra units, the
 * "In progress" tile, a trade. Sent to Thoth as one request; Thoth's IDs are kept for the status sync.
 */
@Entity()
class SerialRequest {
  @PrimaryGeneratedColumn()
  public id: number;

  @ManyToOne(() => MediaRequest, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @Index()
  public request: MediaRequest;

  /** `volume` | `chapter` | `issue`; null = Thoth's default for the series. */
  @Column({ nullable: true, type: 'varchar' })
  public unitKind?: string | null;

  /** First unit, as text; null with `toUnit` null = the whole series. */
  @Column({ nullable: true, type: 'varchar' })
  public fromUnit?: string | null;

  /** Last unit, as text; null = open-ended ("all + future"). */
  @Column({ nullable: true, type: 'varchar' })
  public toUnit?: string | null;

  @Column({ type: 'simple-json', default: '[]' })
  public extraUnits: string[];

  @Column({ default: false })
  public followFuture: boolean;

  /** The "In progress" tile: chapters after the last volume. */
  @Column({ default: false })
  public isLoose: boolean;

  /** Comics: a trade (TPB/HC) by ComicVine issue ID; Thoth requests the issues it reprints. */
  @Column({ nullable: true, type: 'int' })
  public tradeCvIssueId?: number | null;

  /**
   * The collected edition requested (catalog plan §7): scriptorium's edition id (ComicVine volume, `metron-…`/`gcd-…`,
   * or MangaBaka collection), its name, Thoth's kind and volume count. All null = the Standard edition (single issues /
   * standard volumes). Sent to Thoth as `edition`; the request's units are then the edition's own volumes.
   */
  @Column({ nullable: true, type: 'varchar' })
  public editionSourceId?: string | null;

  @Column({ nullable: true, type: 'varchar' })
  public editionName?: string | null;

  @Column({ nullable: true, type: 'varchar' })
  public editionKind?: string | null;

  @Column({ nullable: true, type: 'int' })
  public editionUnitCount?: number | null;

  @Column({ nullable: true, type: 'int' })
  public thothRequestId?: number | null;

  /** Thoth root folder an advanced requester chose; null = Thoth's first for the kind. */
  @Column({ nullable: true, type: 'varchar' })
  public thothRootFolder?: string | null;

  /** Thoth profile an advanced requester chose; null = Thoth's first for the kind. */
  @Column({ nullable: true, type: 'int' })
  public thothProfileId?: number | null;

  @Column({ nullable: true, type: 'int' })
  public thothSeriesId?: number | null;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<SerialRequest>) {
    Object.assign(this, init);
  }
}

export default SerialRequest;
