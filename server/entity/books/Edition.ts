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

@Entity()
@Index(['media', 'hardcoverEditionId'], { unique: true })
@Index('IDX_edition_media_book_level_format', ['media', 'format'], {
  unique: true,
  where: '"hardcoverEditionId" IS NULL',
})
class Edition {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ nullable: true, type: 'int' })
  public hardcoverEditionId?: number | null;

  /** The Audible recording the file is, when nabus knows it. */
  @Column({ nullable: true, type: 'varchar' })
  public asin?: string | null;

  @Column({ type: 'varchar' })
  public format: 'audiobook' | 'ebook';

  @Column({ type: 'int', default: MediaStatus.UNKNOWN })
  public status: MediaStatus;

  @Column({ nullable: true, type: 'int' })
  public externalServiceId?: number | null;

  @Column({ nullable: true, type: 'int' })
  public serviceId?: number | null;

  @Column({ nullable: true, type: 'varchar' })
  public ratingKey?: string | null;

  @Column({ nullable: true, type: 'int' })
  public kavitaSeriesId?: number | null;

  @ManyToOne(() => Media, (media) => media.editions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @Index()
  public media: Promise<Media>;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<Edition>) {
    Object.assign(this, init);
  }
}

export default Edition;
