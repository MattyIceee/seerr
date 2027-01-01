import { MediaStatus } from '@server/constants/media';
import Media from '@server/entity/Media';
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
 * One volume, issue or loose-chapter range of a manga or comic series (fork), like `season` for TV (design §8.1).
 * Filled by the Kavita serials scanner; loose chapters are one `chapter` row per series (`number` = "1180–1191").
 */
@Entity()
@Index(['media', 'kind', 'number'], { unique: true })
class MediaUnit {
  @PrimaryGeneratedColumn()
  public id: number;

  @ManyToOne(() => Media, { nullable: false, onDelete: 'CASCADE' })
  public media: Media;

  /** `volume` | `chapter` | `issue`. */
  @Column({ type: 'varchar' })
  public kind: string;

  /** The unit as text: "12", "10.5", or a chapter range "1180-1191". */
  @Column({ type: 'varchar' })
  public number: string;

  @Column({ type: 'int', default: MediaStatus.UNKNOWN })
  public status: MediaStatus;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<MediaUnit>) {
    Object.assign(this, init);
  }
}

export default MediaUnit;
